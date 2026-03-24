# Medical STT POC

A proof-of-concept **medical dictation app** that converts speech to text entirely on-device using [OpenAI Whisper](https://github.com/openai/whisper) AI. Built with React Native and Expo.

**No internet required. No data leaves the device. Fully offline.**

## Features

- **On-device transcription** — Powered by [whisper.rn](https://github.com/whisper-rn/whisper.rn) (whisper.cpp for React Native)
- **Multilingual** — Automatic language detection supporting 99 languages including English, German, Spanish, French, and more
- **Record → Play → Transcribe** workflow — Verify your audio before transcribing
- **Audio playback** — Listen to recordings to confirm speech was captured correctly
- **Progress tracking** — Real-time transcription progress bar
- **Privacy-first** — All processing happens locally on the device, no cloud APIs

## How It Works

```
┌──────────┐     ┌────────────┐     ┌────────────────┐     ┌─────────────┐
│  Start    │────▶│  Recording  │────▶│  Play / Verify  │────▶│  Transcribe │
│  (record) │     │  (WAV PCM)  │     │  (playback)     │     │  (Whisper)  │
└──────────┘     └────────────┘     └────────────────┘     └─────────────┘
```

1. **Start** — Tap the record button to begin capturing audio (16kHz mono WAV PCM via whisper.rn's native audio capture)
2. **Stop** — Audio is saved as a WAV file on the device
3. **Play** — Listen to the recording to verify speech was captured correctly
4. **Transcribe** — Run Whisper AI on the audio file, with a progress bar showing completion
5. **Result** — Full transcription appears in the text area

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | [Expo](https://expo.dev) (SDK 55) + [React Native](https://reactnative.dev) 0.83 |
| Speech-to-Text | [whisper.rn](https://github.com/whisper-rn/whisper.rn) v0.5 (whisper.cpp bindings) |
| Model | [Whisper Base](https://huggingface.co/ggerganov/whisper.cpp) multilingual (141 MB, GGML format) |
| Audio | [expo-av](https://docs.expo.dev/versions/latest/sdk/audio/) for playback |
| File System | [expo-file-system](https://docs.expo.dev/versions/latest/sdk/filesystem/) v55 (new File/Directory API) |

## Prerequisites

- **Node.js** >= 18
- **Java** JDK 17 (for Android builds)
- **Android SDK** with NDK 27.1.12297006
- ~500 MB free disk space (for model + build artifacts)

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/jaydeep82/medical-stt-poc.git
cd medical-stt-poc
```

### 2. Install dependencies

```bash
npm install
```

### 3. Download the Whisper model

The Whisper model file (~141 MB) is too large for GitHub. Download it manually:

```bash
mkdir -p assets/models
curl -L -o assets/models/ggml-base.bin \
  https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin
```

#### Alternative models

You can swap in a different Whisper model depending on your accuracy/speed needs:

| Model | Size | English-only | Multilingual | Relative Speed |
|-------|------|:------------:|:------------:|:--------------:|
| `ggml-tiny` | 75 MB | `ggml-tiny.en.bin` | `ggml-tiny.bin` | Fastest |
| `ggml-base` | 141 MB | `ggml-base.en.bin` | **`ggml-base.bin`** (default) | Fast |
| `ggml-small` | 466 MB | `ggml-small.en.bin` | `ggml-small.bin` | Moderate |
| `ggml-medium` | 1.5 GB | `ggml-medium.en.bin` | `ggml-medium.bin` | Slow |

All models available at: https://huggingface.co/ggerganov/whisper.cpp/tree/main

> If you change the model filename, update the `require()` path in `App.js` line 86.

### 4. Generate Android native project

```bash
npx expo prebuild --platform android
```

### 5. Build and run

#### Development build

```bash
npx expo run:android
```

#### Release APK

```bash
cd android
export JAVA_HOME="/path/to/jdk17"
./gradlew assembleRelease
```

The APK will be at: `android/app/build/outputs/apk/release/app-release.apk`

#### Install on device

```bash
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

## Project Structure

```
medical-stt-poc/
├── App.js                  # Main application (single-file app)
├── app.json                # Expo configuration
├── metro.config.js         # Metro bundler config (enables .bin asset bundling)
├── package.json            # Dependencies
├── index.js                # Entry point
├── assets/
│   ├── models/
│   │   └── ggml-base.bin   # Whisper model (not in git, download separately)
│   ├── icon.png
│   └── ...
└── android/                # Generated native project (in .gitignore)
```

## Architecture Notes

### Why whisper.rn's `transcribeRealtime` for recording?

Android's `MediaRecorder` (used by `expo-av` Recording) does not support WAV PCM output — it produces 3GPP/AMR containers regardless of the file extension. Whisper requires 16kHz mono 16-bit PCM WAV input.

**Solution:** We use whisper.rn's `transcribeRealtime()` with `audioOutputPath` to record audio. This uses Android's `AudioRecord` API which captures raw PCM data and saves it as a proper WAV file — exactly the format Whisper needs for transcription.

### expo-file-system v55

This project uses the new `File`, `Directory`, and `Paths` classes from `expo-file-system` v55. The legacy API (`getInfoAsync`, `makeDirectoryAsync`, `copyAsync`) throws at runtime in SDK 54+.

### Model loading flow

On first launch:
1. The Whisper model is bundled inside the APK as a metro asset
2. The app copies it from the APK to the device's document directory
3. Subsequent launches skip the copy (file already exists)
4. `initWhisper()` loads the model into memory (~141 MB RAM)

## Supported Languages

Whisper's multilingual model automatically detects the spoken language. The top supported languages include:

English, German, French, Spanish, Italian, Portuguese, Dutch, Polish, Russian, Chinese, Japanese, Korean, Arabic, Hindi, Turkish, Vietnamese, Thai, Indonesian, and [90+ more](https://github.com/openai/whisper#available-models-and-languages).

> For English-only use cases, the `ggml-base.en.bin` model is slightly more accurate and faster.

## Limitations

- **POC only** — Not intended for production medical use without proper validation
- **Model size** — The base model adds ~141 MB to the APK size
- **RAM usage** — Whisper base model requires ~141 MB RAM during transcription
- **Recording length** — Configured for up to 5 minutes per recording
- **No iOS build tested** — Currently built and tested on Android only
- **Single recording** — One recording at a time (no session history)

## Troubleshooting

### "Failed to load the speech recognition model"

- Ensure `assets/models/ggml-base.bin` exists and is ~141 MB
- Clear app data and restart to force re-copy of the model

### "No speech detected in recording"

- Ensure microphone permission is granted
- Speak clearly and close to the microphone
- Check that the recording plays back audio correctly using the Play button

### Build fails with NDK error

- Ensure NDK version `27.1.12297006` is installed via Android SDK Manager
- The NDK version is configured in `app.json` under `expo-build-properties`

### APK too large

- The ~200 MB APK size is mostly the Whisper model (141 MB)
- Use `ggml-tiny.bin` (75 MB) for a smaller APK at the cost of accuracy

## License

MIT