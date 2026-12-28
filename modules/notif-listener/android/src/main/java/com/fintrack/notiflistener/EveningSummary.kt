package com.fintrack.notiflistener

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

/** One reminder around 21:00 WIB with today's spending, built from the last numbers the app stored. */
object EveningSummary {
  const val ID = 7302
  const val ACTION = "com.fintrack.notiflistener.EVENING"
  private const val CHANNEL = "evening_summary"
  private const val HOUR = 21
  private val WIB: TimeZone = TimeZone.getTimeZone("Asia/Jakarta")

  /** spent < 0 means "do not show amounts" (the app is protected with a PIN). */
  data class Snapshot(val date: String, val spent: Long, val count: Int, val review: Int)

  fun nextTime(now: Long, hour: Int = HOUR): Long = Calendar.getInstance(WIB).run {
    timeInMillis = now
    set(Calendar.HOUR_OF_DAY, hour); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 0); set(Calendar.MILLISECOND, 0)
    if (timeInMillis <= now) add(Calendar.DAY_OF_MONTH, 1)
    timeInMillis
  }

  fun today(now: Long): String = Calendar.getInstance(WIB).run {
    timeInMillis = now
    String.format(Locale.US, "%04d-%02d-%02d", get(Calendar.YEAR), get(Calendar.MONTH) + 1, get(Calendar.DAY_OF_MONTH))
  }

  fun text(s: Snapshot, today: String, waiting: Int): String {
    val fresh = s.date == today
    val parts = mutableListOf<String>()
    if (fresh && s.count > 0) {
      parts += if (s.spent < 0) "${s.count} pengeluaran tercatat hari ini." else "Hari ini keluar Rp${rupiah(s.spent)} dari ${s.count} transaksi."
    } else if (waiting == 0) {
      parts += "Belum ada pengeluaran tercatat hari ini. Ada yang lupa?"
    }
    if (waiting > 0) parts += "$waiting catatan baru menunggu, buka FinTrack untuk memasukkannya."
    if (s.review > 0) parts += "${s.review} perlu dicek."
    return parts.joinToString(" ")
  }

  internal fun rupiah(n: Long) = String.format(Locale.US, "%,d", n).replace(',', '.')

  private fun alarm(c: Context) = PendingIntent.getBroadcast(c, 4, Intent(ACTION).setClass(c, SystemReceiver::class.java),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  /** Inexact on purpose: a few minutes do not matter and it needs no special permission. */
  fun schedule(c: Context) {
    val am = c.getSystemService(AlarmManager::class.java) ?: return
    if (NotifStore.flag(c, NotifStore.SUMMARY)) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nextTime(System.currentTimeMillis()), alarm(c))
    else am.cancel(alarm(c))
  }

  fun post(c: Context) {
    val nm = c.getSystemService(NotificationManager::class.java) ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(NotificationChannel(CHANNEL, "Ringkasan malam", NotificationManager.IMPORTANCE_DEFAULT))
    }
    val text = text(NotifStore.snapshot(c), today(System.currentTimeMillis()), NotifStore.pending(c).size)
    nm.notify(ID, QuickPanel.builder(c, CHANNEL).setSmallIcon(Icon.createWithResource(c, R.drawable.ic_fintrack_quick))
      .setContentTitle("Ringkasan hari ini").setContentText(text).setStyle(Notification.BigTextStyle().bigText(text))
      .setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE).setContentIntent(QuickPanel.openApp(c)).build())
  }
}

/** The evening alarm, plus restoring panel and alarm after a restart or an app update. */
class SystemReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    when (i.action) {
      EveningSummary.ACTION -> { if (NotifStore.flag(c, NotifStore.SUMMARY)) EveningSummary.post(c); EveningSummary.schedule(c) }
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> { QuickPanel.show(c); QuickPanel.scheduleNewDay(c); EveningSummary.schedule(c) }
      QuickPanel.ACTION_DAY -> { QuickPanel.show(c); QuickPanel.scheduleNewDay(c) }
    }
  }
}
