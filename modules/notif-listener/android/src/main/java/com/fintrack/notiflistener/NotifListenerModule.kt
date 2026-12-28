package com.fintrack.notiflistener

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.service.notification.NotificationListenerService
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class NotifListenerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("NotifListener")

    AsyncFunction("isAccessGranted") { isGranted(context) }

    AsyncFunction("openAccessSettings") { openAccessSettings(context) }

    AsyncFunction("openAppInfo") {
      start(context, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
    }

    AsyncFunction("setConfig") { enabled: Boolean, packages: List<String> ->
      NotifStore.setConfig(context, enabled, packages)
      // Some phones unbind listeners aggressively; ask Android to reconnect when needed.
      if (enabled && isGranted(context) && !NotifCaptureService.connected) {
        NotificationListenerService.requestRebind(component(context))
      }
    }

    AsyncFunction("getPending") { NotifStore.pending(context) }

    AsyncFunction("removePending") { ids: List<String> -> NotifStore.remove(context, ids) }

    AsyncFunction("setQuickPanel") { enabled: Boolean ->
      NotifStore.setFlag(context, NotifStore.PANEL, enabled)
      // Showing it again also clears "waiting" once the app has read the queue.
      if (enabled) QuickPanel.show(context) else QuickPanel.hide(context)
      QuickPanel.scheduleNewDay(context)
    }

    AsyncFunction("startVoice") { context.startActivity(VoiceActivity.intent(context)) }

    AsyncFunction("takeVoiceDraft") { NotifStore.takeVoiceDraft(context) }

    AsyncFunction("pinVoiceWidget") { VoiceWidget.pin(context) }

    AsyncFunction("setEveningSummary") { enabled: Boolean ->
      NotifStore.setFlag(context, NotifStore.SUMMARY, enabled)
      EveningSummary.schedule(context)
    }

    AsyncFunction("setSnapshot") { date: String, spent: Double, count: Int, review: Int ->
      NotifStore.setSnapshot(context, EveningSummary.Snapshot(date, spent.toLong(), count, review))
    }

    AsyncFunction("setAllowance") { date: String, today: Double, next: Double ->
      NotifStore.setAllowance(context, NotifStore.Allowance(date, today.toLong(), next.toLong()))
      QuickPanel.show(context)
      QuickPanel.scheduleNewDay(context)
    }

    AsyncFunction("setAsk") { enabled: Boolean, hideAmounts: Boolean, contacts: String ->
      NotifStore.setAskConfig(context, NotifStore.Ask(enabled, hideAmounts, contacts))
    }

    AsyncFunction("clearAsks") { AskTransfer.clear(context) }

    AsyncFunction("readReceipt") { uri: String, promise: Promise ->
      readReceipt(context, uri, { promise.resolve(it) }, { promise.reject("ERR_RECEIPT", it.message ?: "Struk tidak terbaca", it) })
    }

    AsyncFunction("clearPending") { NotifStore.clear(context) }

    AsyncFunction("listApps") { listApps(context) }
  }
}

internal fun component(c: Context) = ComponentName(c, NotifCaptureService::class.java)

internal fun isGranted(c: Context): Boolean {
  val flat = Settings.Secure.getString(c.contentResolver, "enabled_notification_listeners") ?: return false
  return flat.split(":").any { ComponentName.unflattenFromString(it) == component(c) }
}

private fun start(c: Context, i: Intent) = c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))

internal fun openAccessSettings(c: Context) {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
    try {
      start(c, Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component(c).flattenToString()))
      return
    } catch (_: Exception) { /* not every vendor has the detail page */ }
  }
  start(c, Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
}

internal fun listApps(c: Context): List<Map<String, String>> {
  val pm = c.packageManager
  return pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
    .filter { it.activityInfo.packageName != c.packageName }
    .distinctBy { it.activityInfo.packageName }
    .map { mapOf("packageName" to it.activityInfo.packageName, "label" to it.loadLabel(pm).toString()) }
    .sortedBy { it["label"]!!.lowercase() }
}
