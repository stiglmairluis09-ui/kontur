import * as BackgroundTask from 'expo-background-task'
import * as TaskManager from 'expo-task-manager'
import { status, sync } from './health.android'

const TASK = 'kontur.sync'
TaskManager.defineTask(TASK, async () => {
  try {
    const s = await status()
    if (s.background) await sync()
    return BackgroundTask.BackgroundTaskResult.Success
  } catch { return BackgroundTask.BackgroundTaskResult.Failed }
})
/** Android decides the exact moment; 60 minutes is the shortest gap we ask for. */
export async function scheduleBackgroundSync() {
  if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return
  if (!(await TaskManager.isTaskRegisteredAsync(TASK))) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 60 })
}
