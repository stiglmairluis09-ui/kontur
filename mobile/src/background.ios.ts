import { background } from './health.ios'
/** Apple Health itself wakes the app. The library registers the observers natively at launch. */
export const scheduleBackgroundSync = background
