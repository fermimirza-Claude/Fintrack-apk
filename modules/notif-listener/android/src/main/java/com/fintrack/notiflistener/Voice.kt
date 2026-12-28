package com.fintrack.notiflistener

import android.app.Activity
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognizerIntent
import android.widget.RemoteViews
import android.widget.Toast

/**
 * Invisible screen between the microphone button and the app. The phone's own speech service listens and
 * returns text; FinTrack never receives audio and needs no microphone permission. The text is kept as a draft
 * that the app shows for confirmation, so nothing is recorded from a misheard number.
 */
class VoiceActivity : Activity() {
  override fun onCreate(state: Bundle?) {
    super.onCreate(state)
    if (state != null) return // recreated while the speech dialog is open: its result still arrives here
    val listen = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "id-ID")
      .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
      .putExtra(RecognizerIntent.EXTRA_PROMPT, "Contoh: kopi 25 ribu, parkir 2 ribu")
      // People pause between purchases. Speech services may ignore these hints.
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 2500L)
      .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 2000L)
    try {
      @Suppress("DEPRECATION") startActivityForResult(listen, REQUEST)
    } catch (_: ActivityNotFoundException) {
      Toast.makeText(this, "Layanan suara tidak ada di HP ini. Pasang atau aktifkan aplikasi Google.", Toast.LENGTH_LONG).show()
      finish()
    }
  }

  @Deprecated("Plain Activity has no newer API")
  override fun onActivityResult(request: Int, result: Int, data: Intent?) {
    if (request != REQUEST) return
    val heard = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS).orEmpty().map { it.trim().take(400) }.filter { it.isNotEmpty() }
    if (result == RESULT_OK && heard.isNotEmpty()) {
      NotifStore.setVoiceDraft(this, heard)
      packageManager.getLaunchIntentForPackage(packageName)?.let { startActivity(it) }
    }
    finish()
  }

  companion object {
    private const val REQUEST = 71
    fun intent(c: Context): Intent = Intent(c, VoiceActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
    fun pending(c: Context): PendingIntent =
      PendingIntent.getActivity(c, 5, intent(c), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }
}

/** Home-screen microphone button. */
class VoiceWidget : AppWidgetProvider() {
  override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) {
    val v = RemoteViews(c.packageName, R.layout.fintrack_voice_widget)
    v.setOnClickPendingIntent(R.id.fintrack_voice_root, VoiceActivity.pending(c))
    ids.forEach { manager.updateAppWidget(it, v) }
  }

  companion object {
    /** Asks the launcher to place the widget. False when the launcher cannot do that. */
    fun pin(c: Context): Boolean {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
      val m = AppWidgetManager.getInstance(c) ?: return false
      return m.isRequestPinAppWidgetSupported && m.requestPinAppWidget(ComponentName(c, VoiceWidget::class.java), null, null)
    }
  }
}
