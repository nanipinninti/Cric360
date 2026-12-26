const { getDefaultConfig } = require("expo/metro-config");
const path = require("node:path");

// The scoring rules and API types are the website's own files.
const config = getDefaultConfig(__dirname);
config.watchFolders = [path.resolve(__dirname, "../../packages/contracts/src")];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, "node_modules")];
module.exports = config;
