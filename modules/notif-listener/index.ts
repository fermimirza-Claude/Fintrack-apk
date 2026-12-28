import { requireOptionalNativeModule } from 'expo';

export interface PendingNotification {
  id: string;
  packageName: string;
  title: string;
  text: string;
  /** Epoch milliseconds when Android posted the notification. */
  postedAt: number;
}

export interface InstalledApp {
  packageName: string;
  label: string;
}

export interface NotifListenerNative {
  isAccessGranted(): Promise<boolean>;
  openAccessSettings(): Promise<void>;
  openAppInfo(): Promise<void>;
  setConfig(enabled: boolean, packages: string[]): Promise<void>;
  getPending(): Promise<PendingNotification[]>;
  removePending(ids: string[]): Promise<void>;
  clearPending(): Promise<void>;
  listApps(): Promise<InstalledApp[]>;
  setQuickPanel(enabled: boolean): Promise<void>;
  /** Opens the phone's speech dialog. The result arrives as a draft when the app is active again. */
  startVoice(): Promise<void>;
  /** What was heard, best guess first; empty when there is nothing new. Reading it clears it. */
  takeVoiceDraft(): Promise<string[]>;
  /** Asks the launcher to add the microphone widget. False when it cannot. */
  pinVoiceWidget(): Promise<boolean>;
  setEveningSummary(enabled: boolean): Promise<void>;
  /** spent < 0: amounts are hidden in the summary. */
  setSnapshot(date: string, spent: number, count: number, review: number): Promise<void>;
}

/** null where the native code is missing (Expo Go, iOS): the feature then shows as unavailable. */
export default requireOptionalNativeModule<NotifListenerNative>('NotifListener');
