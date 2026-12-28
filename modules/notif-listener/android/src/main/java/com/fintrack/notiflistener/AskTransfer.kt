package com.fintrack.notiflistener

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.RemoteInput
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import org.json.JSONArray

/**
 * Right after an outgoing transfer: "Transfer Rp150.000 ke Istri, untuk apa?". The answer waits in the queue and is
 * joined to the transfer when the app is opened. No answer changes nothing: the transfer is recorded either way.
 */
object AskTransfer {
  /** Queue source of answers. Same as ANSWER_SOURCE in src/services/transfers.ts. */
  const val SOURCE = "@answer"
  const val KEY_TEXT = "answer"
  const val ACTION = "com.fintrack.notiflistener.ANSWER"
  const val EXTRA_REF = "ref"
  const val EXTRA_ID = "nid"
  const val TAG = "ask"
  private const val CHANNEL = "ask_transfer"
  private const val REPOST_MS = 120_000L

  /** A recipient the app knows: how to call them, whether to ask, and the answers given most often. */
  data class Contact(val name: String, val label: String, val ask: Boolean, val quick: List<String>)

  private val SENT = Regex("""\b(?:transfer|mentransfer|mengirim|kirim|terkirim|bi-?fast|trsf)\b""", RegexOption.IGNORE_CASE)
  private val TO = Regex("""\b(?:ke|kepada|to|keluar|db)\b""", RegexOption.IGNORE_CASE)
  private val DONE = Regex("""\b(?:berhasil|sukses|successful(?:ly)?|telah|sudah|terkirim|mengirim|selesai|db)\b""", RegexOption.IGNORE_CASE)
  private val NOT = Regex(
    """\b(?:masuk|diterima|menerima|terima|gagal|ditolak|dibatalkan|batal|pending|menunggu|sedang|failed|top\s?-?up|isi saldo|tarik tunai|minta|meminta|permintaan|promo|gratis|diskon|cashback|virtual account|qris|jatuh tempo|tagihan|kantong|pocket)\b|\b(?:ke|kepada|to)\s+(?:kamu|anda|you|rekening\s*(?:kamu|anda|mu)|rekeningmu)\b""",
    RegexOption.IGNORE_CASE,
  )
  private val AMOUNT = Regex("""(?:\brp|\bidr)\.?\s*(\d[\d.,]*)""", RegexOption.IGNORE_CASE)

  /** Careful on purpose: a missed one is still asked inside the app, which reads the text properly. */
  fun isTransferOut(t: String): Boolean = SENT.containsMatchIn(t) && TO.containsMatchIn(t) && DONE.containsMatchIn(t) && !NOT.containsMatchIn(t)

  fun amount(t: String): String? = AMOUNT.find(t)?.groupValues?.get(1)
    ?.replace(Regex("[.,]+$"), "")?.replace(Regex("[.,]\\d{1,2}$"), "")?.replace(Regex("[.,]"), "")?.toLongOrNull()?.let { "Rp${EveningSummary.rupiah(it)}" }

  fun contacts(json: String): List<Contact> = try {
    JSONArray(json).let { a -> List(a.length()) { i -> a.getJSONObject(i).let { o ->
      val q = o.optJSONArray("quick")
      Contact(o.optString("name"), o.optString("label"), o.optBoolean("ask", true), List(q?.length() ?: 0) { q!!.getString(it) })
    } } }
  } catch (_: Exception) { emptyList() }

  /** Only the part after "ke": the sender's own name may be in the text too. */
  private val RECEIVER = Regex("""\b(?:ke|kepada|to)\b(.*?)(?:\b(?:dari|from)\b|$)""", setOf(RegexOption.IGNORE_CASE, RegexOption.DOT_MATCHES_ALL))
  fun receiver(t: String): String = RECEIVER.find(t)?.groupValues?.get(1) ?: t

  private fun words(s: String) = s.lowercase().split(Regex("[^a-z]+")).filter { it.length > 1 }.toSet()
  fun find(text: String, all: List<Contact>): Contact? = words(text).let { w -> all.firstOrNull { c -> words(c.name).let { it.isNotEmpty() && w.containsAll(it) } } }

  fun maybeAsk(c: Context, pkg: String, title: String, text: String, postedAt: Long) {
    val cfg = NotifStore.askConfig(c)
    val all = "$title\n$text"
    if (!cfg.enabled || !isTransferOut(all)) return
    // Notifications found again after a restart are old news; the app asks about those.
    if (System.currentTimeMillis() - postedAt > 6 * 3600_000L) return
    val who = find(receiver(all), contacts(cfg.contacts))
    if (who?.ask == false) return
    val id = "$pkg|$all".hashCode()
    if (!NotifStore.firstAsk(c, id, postedAt, REPOST_MS)) return
    val money = if (cfg.hideAmounts) null else amount(all)
    val question = listOfNotNull("Transfer", money, who?.label?.takeIf { it.isNotEmpty() }?.let { "ke $it" }).joinToString(" ") + ", untuk apa?"
    show(c, id, "$pkg|$postedAt", question, who?.quick.orEmpty())
  }

  private fun answer(c: Context, id: Int, ref: String, slot: Int, preset: String?): PendingIntent {
    // The data makes every notification and button its own intent.
    val i = Intent(ACTION).setClass(c, AnswerReceiver::class.java).setData(Uri.parse("fintrack-ask:$id/$slot")).putExtra(EXTRA_REF, ref).putExtra(EXTRA_ID, id)
    if (preset != null) i.putExtra(KEY_TEXT, preset)
    val kind = if (preset == null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else if (preset == null) 0 else PendingIntent.FLAG_IMMUTABLE
    return PendingIntent.getBroadcast(c, 7, i, PendingIntent.FLAG_UPDATE_CURRENT or kind)
  }

  private fun base(c: Context): Notification.Builder {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      c.getSystemService(NotificationManager::class.java)?.createNotificationChannel(NotificationChannel(CHANNEL, "Tanya tujuan transfer", NotificationManager.IMPORTANCE_HIGH))
    }
    return QuickPanel.builder(c, CHANNEL).setSmallIcon(Icon.createWithResource(c, R.drawable.ic_fintrack_quick))
      .setVisibility(Notification.VISIBILITY_PRIVATE).setAutoCancel(true)
  }

  private fun show(c: Context, id: Int, ref: String, question: String, quick: List<String>) {
    val icon = Icon.createWithResource(c, R.drawable.ic_fintrack_quick)
    val b = base(c).setContentTitle(question).setContentText("Jawab singkat, misalnya: sayur").setContentIntent(QuickPanel.openApp(c))
      .addAction(Notification.Action.Builder(icon, "Jawab", answer(c, id, ref, 0, null))
        .addRemoteInput(RemoteInput.Builder(KEY_TEXT).setLabel("sayur, popok, token listrik").build()).build())
    quick.take(2).forEachIndexed { n, q -> b.addAction(Notification.Action.Builder(icon, q, answer(c, id, ref, n + 1, q)).build()) }
    c.getSystemService(NotificationManager::class.java)?.notify(TAG, id, b.build())
  }

  /** Replacing the notification also ends the "sending" state of the reply field; it then goes away by itself. */
  fun confirm(c: Context, id: Int, text: String) {
    c.getSystemService(NotificationManager::class.java)?.notify(TAG, id, base(c).setContentTitle("✓ $text").setContentText("Tersimpan. Masuk saat FinTrack dibuka.")
      .setOnlyAlertOnce(true).setTimeoutAfter(5000).setContentIntent(QuickPanel.openApp(c)).build())
  }

  /** The app asks from here on, so open questions in the panel are removed. */
  fun clear(c: Context) {
    val nm = c.getSystemService(NotificationManager::class.java) ?: return
    try { nm.activeNotifications.filter { it.tag == TAG }.forEach { nm.cancel(TAG, it.id) } } catch (_: Exception) { }
  }
}

class AnswerReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, i: Intent) {
    if (i.action != AskTransfer.ACTION) return
    val ref = i.getStringExtra(AskTransfer.EXTRA_REF) ?: return
    val typed = RemoteInput.getResultsFromIntent(i)?.getCharSequence(AskTransfer.KEY_TEXT)?.toString()
    val text = (typed ?: i.getStringExtra(AskTransfer.KEY_TEXT)).orEmpty().trim().take(60)
    if (text.isEmpty()) return
    NotifStore.enqueue(c, AskTransfer.SOURCE, ref, text, System.currentTimeMillis())
    AskTransfer.confirm(c, i.getIntExtra(AskTransfer.EXTRA_ID, 0), text)
  }
}
