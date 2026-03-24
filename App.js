import { useState, useEffect, useRef, useCallback } from "react";
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  SafeAreaView,
  Platform,
  ActivityIndicator,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { Audio } from "expo-av";
import { initWhisper } from "whisper.rn";
import { Paths, File, Directory } from "expo-file-system";

const APP_STATES = {
  IDLE: "idle",
  RECORDING: "recording",
  RECORDED: "recorded",
  PLAYING: "playing",
  TRANSCRIBING: "transcribing",
  LOADING_MODEL: "loading_model",
};

export default function App() {
  const [appState, setAppState] = useState(APP_STATES.IDLE);
  const [transcribedText, setTranscribedText] = useState("");
  const [elapsedTime, setElapsedTime] = useState(0);
  const [recordedDuration, setRecordedDuration] = useState(0);
  const [hasPermission, setHasPermission] = useState(false);
  const [modelReady, setModelReady] = useState(false);
  const [modelProgress, setModelProgress] = useState("");
  const [audioFilePath, setAudioFilePath] = useState(null);
  const [transcribeProgress, setTranscribeProgress] = useState(0);
  const [playbackPosition, setPlaybackPosition] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(0);

  const whisperContextRef = useRef(null);
  const realtimeRef = useRef(null);
  const soundRef = useRef(null);
  const timerRef = useRef(null);
  const startTimeRef = useRef(null);
  const scrollViewRef = useRef(null);

  useEffect(() => {
    requestPermissions();
    loadWhisperModel();
    return () => {
      clearTimer();
      if (realtimeRef.current) {
        realtimeRef.current.stop();
      }
      if (soundRef.current) {
        soundRef.current.unloadAsync();
      }
      if (whisperContextRef.current) {
        whisperContextRef.current.release();
      }
    };
  }, []);

  const requestPermissions = async () => {
    try {
      const { status } = await Audio.requestPermissionsAsync();
      if (status !== "granted") {
        Alert.alert(
          "Permission Required",
          "Microphone permission is needed for recording."
        );
        return;
      }
      setHasPermission(true);
    } catch (error) {
      console.error("Permission error:", error);
      Alert.alert("Error", "Failed to request permissions.");
    }
  };

  const loadWhisperModel = async () => {
    try {
      setModelProgress("Loading Whisper model...");
      setAppState(APP_STATES.LOADING_MODEL);

      const modelAsset = require("./assets/models/ggml-base.bin");
      const modelDir = new Directory(Paths.document, "models");
      const modelFile = new File(Paths.document, "models", "ggml-base.bin");

      if (!modelDir.exists) {
        modelDir.create({ intermediates: true });
      }

      if (!modelFile.exists) {
        setModelProgress("Copying model to storage...");
        const { Asset } = require("expo-asset");
        const asset = Asset.fromModule(modelAsset);
        await asset.downloadAsync();
        const assetFile = new File(asset.localUri);
        assetFile.copy(modelFile);
      }

      setModelProgress("Initializing Whisper engine...");

      const modelPath = modelFile.uri.startsWith("file://")
        ? modelFile.uri.slice(7)
        : modelFile.uri;

      const ctx = await initWhisper({
        filePath: modelPath,
      });

      whisperContextRef.current = ctx;
      setModelReady(true);
      setAppState(APP_STATES.IDLE);
      setModelProgress("");
      console.log("Whisper model loaded successfully");
    } catch (error) {
      console.error("Failed to load Whisper model:", error);
      setAppState(APP_STATES.IDLE);
      setModelProgress("");
      Alert.alert(
        "Model Error",
        "Failed to load the speech recognition model. Please restart the app.\n\n" +
          error.message
      );
    }
  };

  // Timer
  const startTimer = useCallback(() => {
    startTimeRef.current = Date.now();
    timerRef.current = setInterval(() => {
      setElapsedTime(Date.now() - startTimeRef.current);
    }, 100);
  }, []);

  const clearTimer = useCallback(() => {
    clearInterval(timerRef.current);
    timerRef.current = null;
    startTimeRef.current = null;
    setElapsedTime(0);
  }, []);

  const formatTime = (ms) => {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
  };

  // Get audio output path for saving WAV
  const getAudioOutputPath = () => {
    const docUri = Paths.document.uri;
    const docPath = docUri.startsWith("file://") ? docUri.slice(7) : docUri;
    return `${docPath}/recording.wav`;
  };

  // ── Record ──

  const handleStartRecording = async () => {
    if (!hasPermission) {
      await requestPermissions();
      if (!hasPermission) return;
    }

    if (!modelReady) {
      Alert.alert("Please Wait", "Speech recognition model is still loading.");
      return;
    }

    try {
      // Clean up previous playback
      if (soundRef.current) {
        await soundRef.current.unloadAsync();
        soundRef.current = null;
      }

      setTranscribedText("");
      setAudioFilePath(null);
      setTranscribeProgress(0);
      setPlaybackPosition(0);
      setPlaybackDuration(0);
      clearTimer();

      const outputPath = getAudioOutputPath();

      // Delete old recording if exists
      const oldFile = new File(Paths.document, "recording.wav");
      if (oldFile.exists) {
        oldFile.delete();
      }

      // Use transcribeRealtime with audioOutputPath to capture proper WAV PCM
      // We ignore the realtime transcription results — user will trigger transcription manually
      const { stop, subscribe } = await whisperContextRef.current.transcribeRealtime({
        realtimeAudioSec: 300, // 5 minutes max
        realtimeAudioSliceSec: 25,
        realtimeAudioMinSec: 2,
        audioOutputPath: outputPath,
      });

      realtimeRef.current = { stop };

      subscribe((event) => {
        if (!event.isCapturing) {
          // Recording finished
          realtimeRef.current = null;
        }
      });

      startTimer();
      setAppState(APP_STATES.RECORDING);
    } catch (error) {
      console.error("Failed to start recording:", error);
      Alert.alert("Error", "Failed to start recording.\n\n" + error.message);
    }
  };

  const handleStopRecording = async () => {
    try {
      if (realtimeRef.current) {
        await realtimeRef.current.stop();
        realtimeRef.current = null;
      }

      const duration = elapsedTime;
      clearTimer();
      setRecordedDuration(duration);

      const outputPath = getAudioOutputPath();
      const wavFile = new File(Paths.document, "recording.wav");

      if (wavFile.exists && wavFile.size > 44) {
        setAudioFilePath(outputPath);
        setAppState(APP_STATES.RECORDED);
        console.log("Audio saved:", outputPath, "Size:", wavFile.size);
      } else {
        Alert.alert("Recording Error", "No audio was captured. Please try again.");
        setAppState(APP_STATES.IDLE);
      }
    } catch (error) {
      console.error("Failed to stop recording:", error);
      clearTimer();
      setAppState(APP_STATES.IDLE);
    }
  };

  // ── Play ──

  const handlePlay = async () => {
    if (!audioFilePath) return;

    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      });

      // Unload previous sound if any
      if (soundRef.current) {
        await soundRef.current.unloadAsync();
      }

      const { sound } = await Audio.Sound.createAsync(
        { uri: `file://${audioFilePath}` },
        { shouldPlay: true },
        (status) => {
          if (status.isLoaded) {
            setPlaybackPosition(status.positionMillis || 0);
            setPlaybackDuration(status.durationMillis || 0);
            if (status.didJustFinish) {
              setAppState(APP_STATES.RECORDED);
              setPlaybackPosition(0);
            }
          }
        }
      );

      soundRef.current = sound;
      setAppState(APP_STATES.PLAYING);
    } catch (error) {
      console.error("Failed to play audio:", error);
      Alert.alert("Playback Error", "Failed to play the recording.\n\n" + error.message);
    }
  };

  const handleStopPlayback = async () => {
    try {
      if (soundRef.current) {
        await soundRef.current.stopAsync();
      }
      setPlaybackPosition(0);
      setAppState(APP_STATES.RECORDED);
    } catch (error) {
      console.error("Failed to stop playback:", error);
      setAppState(APP_STATES.RECORDED);
    }
  };

  // ── Transcribe ──

  const handleTranscribe = async () => {
    if (!audioFilePath || !whisperContextRef.current) return;

    try {
      // Stop playback if playing
      if (soundRef.current) {
        await soundRef.current.stopAsync();
      }

      setAppState(APP_STATES.TRANSCRIBING);
      setTranscribeProgress(0);
      setTranscribedText("");

      console.log("Starting transcription for:", audioFilePath);

      const { promise } = whisperContextRef.current.transcribe(audioFilePath, {
        onProgress: (progress) => {
          setTranscribeProgress(Math.round(progress));
        },
      });

      const { result } = await promise;

      setTranscribedText(result?.trim() || "(No speech detected in recording)");
      setAppState(APP_STATES.RECORDED);
      console.log("Transcription complete");
    } catch (error) {
      console.error("Transcription failed:", error);
      setAppState(APP_STATES.RECORDED);
      Alert.alert(
        "Transcription Error",
        "Failed to transcribe the recording.\n\n" + error.message
      );
    }
  };

  // ── New Recording ──

  const handleNewRecording = async () => {
    if (soundRef.current) {
      await soundRef.current.unloadAsync();
      soundRef.current = null;
    }
    setTranscribedText("");
    setAudioFilePath(null);
    setRecordedDuration(0);
    setTranscribeProgress(0);
    setPlaybackPosition(0);
    setPlaybackDuration(0);
    setAppState(APP_STATES.IDLE);
  };

  const isIdle = appState === APP_STATES.IDLE;
  const isRecording = appState === APP_STATES.RECORDING;
  const isRecorded = appState === APP_STATES.RECORDED;
  const isPlaying = appState === APP_STATES.PLAYING;
  const isTranscribing = appState === APP_STATES.TRANSCRIBING;
  const isLoadingModel = appState === APP_STATES.LOADING_MODEL;
  const hasRecording = isRecorded || isPlaying || isTranscribing;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Medical Dictation</Text>
        <View style={styles.headerRow}>
          <Text style={styles.headerSubtitle}>Record & Transcribe</Text>
          <View
            style={[
              styles.modelBadge,
              modelReady ? styles.modelBadgeReady : styles.modelBadgeLoading,
            ]}
          >
            <Text style={styles.modelBadgeText}>
              {modelReady ? "Whisper Ready" : "Loading..."}
            </Text>
          </View>
        </View>
      </View>

      {/* Model Loading Screen */}
      {isLoadingModel && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#3B82F6" />
          <Text style={styles.loadingText}>{modelProgress}</Text>
          <Text style={styles.loadingSubtext}>
            This may take a moment on first launch
          </Text>
        </View>
      )}

      {!isLoadingModel && (
        <>
          {/* Status & Timer */}
          <View style={styles.statusSection}>
            <View
              style={[
                styles.statusIndicator,
                isRecording && styles.statusRecording,
                isPlaying && styles.statusPlaying,
                isTranscribing && styles.statusTranscribing,
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  isRecording && styles.dotRecording,
                  isPlaying && styles.dotPlaying,
                  isTranscribing && styles.dotTranscribing,
                ]}
              />
              <Text style={styles.statusText}>
                {isRecording
                  ? "Recording..."
                  : isPlaying
                    ? "Playing..."
                    : isTranscribing
                      ? `Transcribing... ${transcribeProgress}%`
                      : hasRecording
                        ? "Recording Complete"
                        : "Ready"}
              </Text>
            </View>
            <Text style={styles.timer}>
              {isRecording
                ? formatTime(elapsedTime)
                : isPlaying
                  ? `${formatTime(playbackPosition)} / ${formatTime(playbackDuration)}`
                  : hasRecording
                    ? formatTime(recordedDuration)
                    : "00:00"}
            </Text>
          </View>

          {/* Controls */}
          <View style={styles.controlsSection}>
            {isRecording ? (
              /* Recording: show Stop */
              <TouchableOpacity
                style={[styles.bigButton, styles.stopButton]}
                onPress={handleStopRecording}
              >
                <Text style={styles.bigButtonIcon}>■</Text>
                <Text style={styles.bigButtonLabel}>Stop</Text>
              </TouchableOpacity>
            ) : isTranscribing ? (
              /* Transcribing: show progress */
              <View style={styles.processingContainer}>
                <ActivityIndicator size="large" color="#3B82F6" />
                <Text style={styles.processingLabel}>
                  Processing with Whisper AI...
                </Text>
                {transcribeProgress > 0 && (
                  <View style={styles.progressBarContainer}>
                    <View
                      style={[
                        styles.progressBar,
                        { width: `${transcribeProgress}%` },
                      ]}
                    />
                  </View>
                )}
              </View>
            ) : hasRecording ? (
              /* Recorded: show Play, Transcribe, New Recording */
              <View style={styles.actionRow}>
                {isPlaying ? (
                  <TouchableOpacity
                    style={[styles.actionButton, styles.playStopButton]}
                    onPress={handleStopPlayback}
                  >
                    <Text style={styles.actionIcon}>■</Text>
                    <Text style={styles.actionLabel}>Stop</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[styles.actionButton, styles.playButton]}
                    onPress={handlePlay}
                  >
                    <Text style={styles.actionIcon}>▶</Text>
                    <Text style={styles.actionLabel}>Play</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={[
                    styles.actionButton,
                    styles.transcribeButton,
                    isPlaying && styles.buttonDisabled,
                  ]}
                  onPress={handleTranscribe}
                  disabled={isPlaying}
                >
                  <Text style={styles.actionIcon}>⚡</Text>
                  <Text style={styles.actionLabel}>Transcribe</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.actionButton,
                    styles.newButton,
                    isPlaying && styles.buttonDisabled,
                  ]}
                  onPress={handleNewRecording}
                  disabled={isPlaying}
                >
                  <Text style={styles.actionIcon}>●</Text>
                  <Text style={styles.actionLabel}>New</Text>
                </TouchableOpacity>
              </View>
            ) : (
              /* Idle: show Start */
              <TouchableOpacity
                style={[
                  styles.bigButton,
                  styles.startButton,
                  !modelReady && styles.buttonDisabled,
                ]}
                onPress={handleStartRecording}
                disabled={!modelReady}
              >
                <Text style={styles.bigButtonIcon}>●</Text>
                <Text style={styles.bigButtonLabel}>Start</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Transcription Output */}
          <View style={styles.transcriptionSection}>
            <View style={styles.transcriptionHeader}>
              <Text style={styles.transcriptionTitle}>Transcription</Text>
              {transcribedText.length > 0 && !isTranscribing && (
                <TouchableOpacity onPress={() => setTranscribedText("")}>
                  <Text style={styles.clearButton}>Clear</Text>
                </TouchableOpacity>
              )}
            </View>
            <ScrollView
              ref={scrollViewRef}
              style={styles.transcriptionBox}
              contentContainerStyle={styles.transcriptionContent}
              onContentSizeChange={() =>
                scrollViewRef.current?.scrollToEnd({ animated: true })
              }
            >
              {transcribedText ? (
                <Text style={styles.transcriptionText}>{transcribedText}</Text>
              ) : (
                <Text style={styles.placeholderText}>
                  {isIdle
                    ? 'Tap "Start" to record your dictation.\nAfter recording, play to verify audio\nthen transcribe with Whisper AI.'
                    : isRecording
                      ? "Recording in progress...\nSpeak clearly into the microphone."
                      : hasRecording
                        ? 'Tap "Play" to verify your recording\nor "Transcribe" to convert speech to text.'
                        : "Processing..."}
                </Text>
              )}
            </ScrollView>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#0F172A",
  },
  header: {
    paddingTop: Platform.OS === "android" ? 40 : 10,
    paddingHorizontal: 24,
    paddingBottom: 16,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: "700",
    color: "#F8FAFC",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
  },
  headerSubtitle: {
    fontSize: 14,
    color: "#94A3B8",
  },
  modelBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  modelBadgeReady: {
    backgroundColor: "#064E3B",
  },
  modelBadgeLoading: {
    backgroundColor: "#78350F",
  },
  modelBadgeText: {
    fontSize: 11,
    fontWeight: "600",
    color: "#F8FAFC",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
  },
  loadingText: {
    color: "#F8FAFC",
    fontSize: 16,
    fontWeight: "600",
  },
  loadingSubtext: {
    color: "#64748B",
    fontSize: 13,
  },
  statusSection: {
    alignItems: "center",
    paddingVertical: 24,
  },
  statusIndicator: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#1E293B",
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 24,
    marginBottom: 16,
  },
  statusRecording: {
    backgroundColor: "#1C1917",
    borderWidth: 1,
    borderColor: "#DC2626",
  },
  statusPlaying: {
    backgroundColor: "#1C1917",
    borderWidth: 1,
    borderColor: "#22C55E",
  },
  statusTranscribing: {
    backgroundColor: "#1C1917",
    borderWidth: 1,
    borderColor: "#3B82F6",
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#475569",
    marginRight: 8,
  },
  dotRecording: {
    backgroundColor: "#DC2626",
  },
  dotPlaying: {
    backgroundColor: "#22C55E",
  },
  dotTranscribing: {
    backgroundColor: "#3B82F6",
  },
  statusText: {
    color: "#F8FAFC",
    fontSize: 15,
    fontWeight: "600",
  },
  timer: {
    fontSize: 48,
    fontWeight: "200",
    color: "#F8FAFC",
    fontVariant: ["tabular-nums"],
  },
  controlsSection: {
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 24,
    minHeight: 150,
    justifyContent: "center",
  },
  bigButton: {
    alignItems: "center",
    justifyContent: "center",
    width: 120,
    height: 120,
    borderRadius: 60,
  },
  startButton: {
    backgroundColor: "#DC2626",
  },
  stopButton: {
    backgroundColor: "#64748B",
  },
  bigButtonIcon: {
    fontSize: 24,
    color: "#FFFFFF",
  },
  bigButtonLabel: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
    marginTop: 4,
  },
  actionRow: {
    flexDirection: "row",
    gap: 16,
    alignItems: "center",
  },
  actionButton: {
    alignItems: "center",
    justifyContent: "center",
    width: 90,
    height: 90,
    borderRadius: 45,
  },
  playButton: {
    backgroundColor: "#22C55E",
  },
  playStopButton: {
    backgroundColor: "#64748B",
  },
  transcribeButton: {
    backgroundColor: "#3B82F6",
  },
  newButton: {
    backgroundColor: "#DC2626",
  },
  buttonDisabled: {
    opacity: 0.4,
  },
  actionIcon: {
    fontSize: 20,
    color: "#FFFFFF",
  },
  actionLabel: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "600",
    marginTop: 4,
  },
  processingContainer: {
    alignItems: "center",
    gap: 12,
    width: "100%",
  },
  processingLabel: {
    color: "#94A3B8",
    fontSize: 14,
    textAlign: "center",
  },
  progressBarContainer: {
    width: "80%",
    height: 6,
    backgroundColor: "#1E293B",
    borderRadius: 3,
    overflow: "hidden",
  },
  progressBar: {
    height: "100%",
    backgroundColor: "#3B82F6",
    borderRadius: 3,
  },
  transcriptionSection: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 16,
  },
  transcriptionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  transcriptionTitle: {
    fontSize: 18,
    fontWeight: "600",
    color: "#F8FAFC",
  },
  clearButton: {
    color: "#3B82F6",
    fontSize: 14,
    fontWeight: "600",
  },
  transcriptionBox: {
    flex: 1,
    backgroundColor: "#1E293B",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#334155",
  },
  transcriptionContent: {
    padding: 16,
    flexGrow: 1,
  },
  transcriptionText: {
    fontSize: 16,
    lineHeight: 26,
    color: "#E2E8F0",
  },
  placeholderText: {
    fontSize: 15,
    color: "#64748B",
    textAlign: "center",
    marginTop: 40,
    lineHeight: 24,
  },
});
