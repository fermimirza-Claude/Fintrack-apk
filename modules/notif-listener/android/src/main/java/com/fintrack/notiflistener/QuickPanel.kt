package com.fintrack.notiflistener

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build

/**
 * A quiet, permanent notification with a reply field: "kopi 25rb" can be noted without opening the app.
 * The text only goes to the on-device queue; the app reads it into the database when it is opened.
 */
object QuickPanel {
  /** Stands in for a package name in the queue. "@" cannot occur in a real one. */
  const val SOURCE = "@quick"
  const val ID = 7301
  const val KEY_TEXT = "text"
  const val EXTRA_ID = "entry"
  const val ACTION_ADD = "com.fintrack.notiflistener.QUICK_ADD"
  const val ACTION_UNDO = "com.fintrack.notiflistener.QUICK_UNDO"
  private const val CHANNEL = "quick_panel"
  const val HINT = "Bicara atau tulis: kopi 25 ribu, parkir 2 ribu"

  private val AMOUNT = Regex("""\d{3,}|\d[\d.,]*\s*(?:rb|ribu|rebu|k|jt|juta)\b|\b(?:ribu|rebu|juta|seratus|ratus|seribu|sejuta|gopek|seceng|goceng|ceban|noban|goban)\b""", RegexOption.IGNORE_CASE)
  private val WORD = Regex("""[a-z]{2}""", RegexOption.IGNORE_CASE)
  private val UNIT = Regex("""\b(?:rp|rb|ribu|rebu|k|jt|juta|se(?:puluh|belas|ratus|ribu|juta)|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|puluh|belas|ratus|setengah|gopek|seceng|goceng|ceban|noban|goban)\b""", RegexOption.IGNORE_CASE)

  /** Rough check so that an obvious mistake is reported right away; the app does the real reading. */
  fun problem(text: String): String? = when {
    !AMOUNT.containsMatchIn(text) -> "Belum dicatat: nominalnya tidak ada. Contoh: kopi 25rb"
    !WORD.containsMatchIn(UNIT.replace(text.replace(Regex("""\d"""), " "), " ")) -> "Belum dicatat: tambahkan keterangan. Contoh: kopi 25rb"
    else -> null
  }

  /** With today's safe amount in front, as long as nothing is waiting that would change it. */
  fun hint(c: Context, now: Long = System.currentTimeMillis()): String {
    val a = NotifStore.allowance(c)
    val amount = when (a.date) {
      EveningSummary.today(now) -> a.today
      EveningSummary.today(now - DAY) -> a.next
      else -> -1L
    }
    return if (amount < 0 || NotifStore.pending(c).isNotEmpty()) HINT else "Aman belanja hari ini Rp${EveningSummary.rupiah(amount)}. $HINT"
  }

  private const val DAY = 86_400_000L
  const val ACTION_DAY = "com.fintrack.notiflistener.NEW_DAY"
  /** Shortly after midnight the amount of the old day is replaced. */
  fun scheduleNewDay(c: Context) {
    val am = c.getSystemService(AlarmManager::class.java) ?: return
    val alarm = PendingIntent.getBroadcast(c, 6, Intent(ACTION_DAY).setClass(c, SystemReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    if (NotifStore.flag(c, NotifStore.PANEL)) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, EveningSummary.nextTime(System.currentTimeMillis(), 0), alarm) else am.cancel(alarm)
  }

  fun show(c: Context, status: String = hint(c), undoId: String? = null) {
    if (!NotifStore.flag(c, NotifStore.PANEL)) return
    val nm = c.getSystemService(NotificationManager::class.java) ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Catat dari panel", NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
    }
    val icon = Icon.createWithResource(c, R.drawable.ic_fintrack_quick)
    // The system writes the typed text into this intent, so it has to be mutable. It names our own receiver explicitly.
    val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    val add = PendingIntent.getBroadcast(c, 1, Intent(ACTION_ADD).setClass(c, QuickReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or mutable)
    val b = builder(c, CHANNEL).setSmallIcon(icon).setContentTitle("Catat cepat").setContentText(status)
      .setStyle(Notification.BigTextStyle().bigText(status))
      .setOngoing(true).setShowWhen(false).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE)
      .setContentIntent(openApp(c))
      .addAction(Notification.Action.Builder(Icon.createWithResource(c, R.drawable.ic_fintrack_mic), "Bicara", VoiceActivity.pending(c)).build())
      .addAction(Notification.Action.Builder(icon, "Tulis", add)
        .addRemoteInput(RemoteInput.Builder(KEY_TEXT).setLabel("kopi 25rb, parkir 2rb").build()).build())
    if (undoId != null) {
      val undo = PendingIntent.getBroadcast(c, 2, Intent(ACTION_UNDO).setClass(c, QuickReceiver::class.java).putExtra(EXTRA_ID, undoId),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      b.addAction(Notification.Action.Builder(icon, "Batalkan", undo).build())
    }
    nm.notify(ID, b.build())
  }

  fun hide(c: Context) { c.getSystemService(NotificationManager::class.java)?.cancel(ID) }

  internal fun openApp(c: Context): PendingIntent? = c.packageManager.getLaunchIntentForPackage(c.packageName)?.let {
    PendingIntent.getActivity(c, 3, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  @Suppress("DEPRECATION")
  internal fun builder(c: Context, channel: String): Notification.Builder =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(c, channel) else Notification.Builder(c).setPriority(Notification.PRIORITY_LOW)
}

class QuickReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    when (i.action) {
      QuickPanel.ACTION_ADD -> {
        val text = RemoteInput.getResultsFromIntent(i)?.getCharSequence(QuickPanel.KEY_TEXT)?.toString()?.trim().orEmpty().take(400)
        val problem = QuickPanel.problem(text)
        // Posting again also ends the "sending" state of the reply field.
        if (problem != null) { QuickPanel.show(c, problem); return }
        val id = NotifStore.enqueue(c, QuickPanel.SOURCE, "", text, System.currentTimeMillis())
        QuickPanel.show(c, "✓ $text. Masuk saat FinTrack dibuka.", id)
      }
      QuickPanel.ACTION_UNDO -> {
        val id = i.getStringExtra(QuickPanel.EXTRA_ID) ?: return
        val removed = NotifStore.remove(c, listOf(id)) > 0
        QuickPanel.show(c, if (removed) "Dibatalkan. ${QuickPanel.HINT}" else "Sudah masuk FinTrack. Hapus dari daftar transaksi.")
      }
    }
  }
}
