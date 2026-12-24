import * as BackgroundTask from 'expo-background-task'
import * as TaskManager from 'expo-task-manager'
import { background, sync } from './health.ios'

const TASK = 'kontur.sync'
TaskManager.defineTask(TASK, async () => {
  try { await sync(); return BackgroundTask.BackgroundTaskResult.Success } catch { return BackgroundTask.BackgroundTaskResult.Failed }
})
/**
 * Apple Health wakes the app by itself when something new arrives. Google Health has to be asked, so iOS
 * is given a task for it. iOS decides when it runs, usually while the phone is charging. With luck, the
 * night is already there when you open Kontur in the morning.
 */
export async function scheduleBackgroundSync() {
  const ask = await background(), on = await TaskManager.isTaskRegisteredAsync(TASK)
  if (!ask) { if (on) await BackgroundTask.unregisterTaskAsync(TASK); return }
  if (!on && (await BackgroundTask.getStatusAsync()) === BackgroundTask.BackgroundTaskStatus.Available) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 60 })
}
