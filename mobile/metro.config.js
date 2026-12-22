const { getDefaultConfig } = require('expo/metro-config')
const path = require('path')

const config = getDefaultConfig(__dirname)
const core = path.resolve(__dirname, '../core')
config.watchFolders = [core]
config.resolver.assetExts.push('html')
// The analysis engine is shared with the web app. It has no dependencies of its own.
config.resolver.resolveRequest = (ctx, name, platform) =>
  name === '@core' || name.startsWith('@core/')
    ? { type: 'sourceFile', filePath: path.join(core, name === '@core' ? 'index.ts' : `${name.slice(6)}.ts`) }
    : ctx.resolveRequest(ctx, name, platform)
module.exports = config
