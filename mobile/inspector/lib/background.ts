import * as BackgroundTask from "expo-background-task";
import * as Network from "expo-network";
import * as TaskManager from "expo-task-manager";
import { pendingPhotos } from "@pi/domain/inspection-sync";
import { makeCall } from "@pi/mobile-kit/api";
import { sampleMode } from "./config";
import { draftJobIds, lastSynced, loadDraft } from "./drafts";
import { syncDraft } from "./sync";
import { accessToken, endSession } from "@pi/mobile-kit/tokens";

/**
 * Uploads while the app is closed (SSOT 141.3): the phone runs this every 15 minutes or more, when it decides
 * (battery, network and the OS have the last word). It finishes what the app could not: waiting photos and drafts.
 * Defined at start-up, outside any screen, as the OS may start the app just to run it.
 */
export const SYNC_TASK = "pi-inspector-sync";

TaskManager.defineTask(SYNC_TASK, async () => {
  try {
    const net = await Network.getNetworkStateAsync();
    if (net.isConnected === false || net.isInternetReachable === false) return BackgroundTask.BackgroundTaskResult.Success;
    const call = makeCall(accessToken, () => endSession("Your sign-in has expired. Sign in again."));
    let failed = false;
    for (const jobId of await draftJobIds()) {
      const draft = await loadDraft(jobId);
      if (draft.submittedAt) continue;
      // Only drafts with something left to send: an unchanged draft costs nothing to skip.
      if (pendingPhotos(draft).length === 0 && draft.updatedAt === (await lastSynced(jobId))) continue;
      if (!(await syncDraft(call, jobId)).ok) failed = true;
    }
    return failed ? BackgroundTask.BackgroundTaskResult.Failed : BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Turned on after sign-in (never in sample mode), off on sign-out. */
export async function enableBackgroundSync(on: boolean): Promise<void> {
  if (sampleMode) return;
  const registered = await TaskManager.isTaskRegisteredAsync(SYNC_TASK);
  if (on && !registered) await BackgroundTask.registerTaskAsync(SYNC_TASK, { minimumInterval: 15 });
  if (!on && registered) await BackgroundTask.unregisterTaskAsync(SYNC_TASK);
}
