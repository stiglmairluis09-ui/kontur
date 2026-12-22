const { withInfoPlist } = require('expo/config-plugins')
/**
 * Must stay first in app.json, so that it runs last. Android needs expo-task-manager, which also adds
 * a background mode on iOS that Kontur does not use: Apple Health wakes the app by itself.
 */
module.exports = config => withInfoPlist(config, c => { delete c.modResults.UIBackgroundModes; return c })
