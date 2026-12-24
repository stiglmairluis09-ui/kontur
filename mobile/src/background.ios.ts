import { background } from './health.ios'
/** Apple Health wakes the app by itself. Google Health is asked whenever Kontur is open, which takes a few seconds. */
export const scheduleBackgroundSync = async () => { await background() }
