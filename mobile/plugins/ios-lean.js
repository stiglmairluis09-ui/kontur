const { withInfoPlist } = require('expo/config-plugins')
/**
 * Must stay first in app.json, so that it runs last. Of the background modes that the packages ask for,
 * Kontur needs one: the task that fetches new data from Google Health while the phone is charging.
 * Apple Health wakes the app without any.
 */
module.exports = config => withInfoPlist(config, c => { c.modResults.UIBackgroundModes = ['processing']; return c })
