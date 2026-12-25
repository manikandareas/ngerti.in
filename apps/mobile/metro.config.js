const path = require('node:path')

const { getDefaultConfig } = require('expo/metro-config')
const { withUniwindConfig } = require('uniwind/metro')

const repo = path.resolve(__dirname, '../..')
const config = getDefaultConfig(__dirname)

config.watchFolders = [path.join(repo, 'packages'), path.join(repo, 'apps/web/shared')]
// Shared files must resolve React and friends from this app.
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules')]

module.exports = withUniwindConfig(config, {
  cssEntryFile: './global.css',
  extraThemes: ['stage'],
})
