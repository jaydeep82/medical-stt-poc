const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

// Allow .bin model files to be bundled as assets
config.resolver.assetExts.push("bin");

module.exports = config;
