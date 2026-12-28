package com.fintrack.notiflistener

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.util.Log

/**
 * Runs in the background once the user grants "notification access". Only apps the user picked are
 * looked at; everything else returns before its content is read. Nothing is sent anywhere.
 */
class NotifCaptureService : NotificationListenerService() {
  companion object {
    @Volatile var connected = false
  }

  override fun onListenerConnected() {
    connected = true
    // Catch payments that arrived while the service was not running (e.g. just after a reboot).
    try { activeNotifications?.forEach { capture(it) } } catch (e: Exception) { warn(e) }
  }

  override fun onListenerDisconnected() { connected = false }

  override fun onDestroy() { connected = false; super.onDestroy() }

  override fun onNotificationPosted(sbn: StatusBarNotification?) {
    try { if (sbn != null) capture(sbn) } catch (e: Exception) { warn(e) }
  }

  private fun capture(sbn: StatusBarNotification) {
    val cfg = NotifStore.config(this)
    if (!cfg.enabled || sbn.packageName !in cfg.packages || sbn.postTime < cfg.enabledAt) return
    val n = sbn.notification ?: return
    if (n.flags and (Notification.FLAG_GROUP_SUMMARY or Notification.FLAG_ONGOING_EVENT) != 0) return
    val x = n.extras ?: return
    val title = x.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
    val text = (x.getCharSequence(Notification.EXTRA_BIG_TEXT)?.takeIf { it.isNotBlank() }
      ?: x.getCharSequence(Notification.EXTRA_TEXT))?.toString()?.trim().orEmpty()
    if (!NotifFilter.shouldKeep("$title\n$text")) return
    // Null: this very notification is already queued, so it was asked about as well.
    if (NotifStore.enqueue(this, sbn.packageName, title.take(200), text.take(1500), sbn.postTime) == null) return
    AskTransfer.maybeAsk(this, sbn.packageName, title.take(200), text.take(1500), sbn.postTime)
  }

  // Never log notification content.
  private fun warn(e: Exception) { Log.w("FinTrackNotif", "capture failed: ${e.javaClass.simpleName}") }
}
