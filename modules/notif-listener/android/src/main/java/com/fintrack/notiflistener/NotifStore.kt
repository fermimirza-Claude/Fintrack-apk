package com.fintrack.notiflistener

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID

/** Settings and a small on-device queue shared by the background service and the app. */
object NotifStore {
  private const val PREFS = "fintrack_notif_capture"
  private const val MAX_QUEUE = 500
  private val lock = Any()

  data class Config(val enabled: Boolean, val packages: Set<String>, val enabledAt: Long)

  private fun prefs(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun config(c: Context): Config {
    val p = prefs(c)
    return Config(
      p.getBoolean("enabled", false),
      p.getStringSet("packages", emptySet())?.toSet() ?: emptySet(),
      p.getLong("enabled_at", 0L),
    )
  }

  fun setConfig(c: Context, enabled: Boolean, packages: List<String>) {
    val old = config(c)
    val e = prefs(c).edit()
    e.putBoolean("enabled", enabled)
    e.putStringSet("packages", packages.toSet())
    if (enabled && !old.enabled) e.putLong("enabled_at", System.currentTimeMillis())
    e.apply()
  }

  const val PANEL = "quick_panel"
  const val SUMMARY = "evening_summary"

  fun flag(c: Context, name: String): Boolean = prefs(c).getBoolean(name, false)
  fun setFlag(c: Context, name: String, on: Boolean) { prefs(c).edit().putBoolean(name, on).apply() }

  fun snapshot(c: Context): EveningSummary.Snapshot = prefs(c).let {
    EveningSummary.Snapshot(it.getString("day", "") ?: "", it.getLong("day_spent", 0L), it.getInt("day_count", 0), it.getInt("day_review", 0))
  }
  fun setSnapshot(c: Context, s: EveningSummary.Snapshot) {
    prefs(c).edit().putString("day", s.date).putLong("day_spent", s.spent).putInt("day_count", s.count).putInt("day_review", s.review).apply()
  }

  /** Safe amount for `date` and for the day after it; negative means "do not show". */
  data class Allowance(val date: String, val today: Long, val next: Long)
  fun allowance(c: Context): Allowance = prefs(c).let { Allowance(it.getString("safe_day", "") ?: "", it.getLong("safe_today", -1L), it.getLong("safe_next", -1L)) }
  fun setAllowance(c: Context, a: Allowance) {
    prefs(c).edit().putString("safe_day", a.date).putLong("safe_today", a.today).putLong("safe_next", a.next).apply()
  }

  /** Whether to ask what a transfer was for, and what is known about recipients (JSON from the app). */
  data class Ask(val enabled: Boolean, val hideAmounts: Boolean, val contacts: String)
  fun askConfig(c: Context): Ask = prefs(c).let { Ask(it.getBoolean("ask_on", false), it.getBoolean("ask_hide", false), it.getString("ask_contacts", "[]") ?: "[]") }
  fun setAskConfig(c: Context, a: Ask) {
    prefs(c).edit().putBoolean("ask_on", a.enabled).putBoolean("ask_hide", a.hideAmounts).putString("ask_contacts", a.contacts).apply()
  }
  /** False when the same text was asked about moments ago: the bank app only posted it again. */
  fun firstAsk(c: Context, id: Int, at: Long, within: Long): Boolean {
    val p = prefs(c)
    if (p.getInt("ask_last", 0) == id && Math.abs(at - p.getLong("ask_last_at", 0L)) <= within) return false
    p.edit().putInt("ask_last", id).putLong("ask_last_at", at).apply()
    return true
  }

  /** Entries that will become new records; answers only complete one. */
  fun waiting(c: Context): Int = pending(c).count { it["packageName"] != AskTransfer.SOURCE }

  /** What the speech service heard, best guess first, until the app has shown it. */
  fun setVoiceDraft(c: Context, heard: List<String>) {
    prefs(c).edit().putString("voice_draft", JSONArray(heard).toString()).commit() // the app may read it right away
  }
  fun takeVoiceDraft(c: Context): List<String> {
    val raw = prefs(c).getString("voice_draft", null) ?: return emptyList()
    prefs(c).edit().remove("voice_draft").apply()
    return try { JSONArray(raw).let { a -> List(a.length()) { a.getString(it) } } } catch (_: Exception) { emptyList() }
  }

  // noBackupFilesDir: the raw queue is never uploaded by Android's cloud backup.
  private fun file(c: Context) = File(c.noBackupFilesDir, "notif_queue.jsonl")

  private fun readLines(c: Context): List<String> {
    val f = file(c)
    return if (f.exists()) f.readLines().filter { it.isNotBlank() } else emptyList()
  }

  private fun writeLines(c: Context, lines: List<String>) {
    val f = file(c)
    if (lines.isEmpty()) { f.delete(); return }
    val tmp = File(f.parentFile, f.name + ".tmp")
    tmp.writeText(lines.joinToString("\n", postfix = "\n"))
    if (!tmp.renameTo(f)) { f.writeText(tmp.readText()); tmp.delete() }
  }

  /** Returns the id of the new entry, or null when the same one is already queued. */
  fun enqueue(c: Context, pkg: String, title: String, text: String, postedAt: Long): String? = synchronized(lock) {
    val lines = readLines(c)
    // Apps often re-post an unchanged notification; an identical one is queued once.
    val duplicate = lines.any {
      val o = parse(it)
      o != null && o.optString("package") == pkg && o.optString("title") == title &&
        o.optString("text") == text && o.optLong("postedAt") == postedAt
    }
    if (duplicate) null else {
      val id = UUID.randomUUID().toString()
      val o = JSONObject()
        .put("id", id).put("package", pkg).put("title", title)
        .put("text", text).put("postedAt", postedAt)
      writeLines(c, (lines + o.toString()).takeLast(MAX_QUEUE))
      id
    }
  }

  fun pending(c: Context): List<Map<String, Any>> = synchronized(lock) {
    readLines(c).mapNotNull { parse(it) }.map {
      mapOf(
        "id" to it.optString("id"),
        "packageName" to it.optString("package"),
        "title" to it.optString("title"),
        "text" to it.optString("text"),
        "postedAt" to it.optLong("postedAt").toDouble(),
      )
    }
  }

  /** Returns how many entries were removed. */
  fun remove(c: Context, ids: List<String>): Int = synchronized(lock) {
    val drop = ids.toSet()
    val lines = readLines(c)
    val keep = lines.filter { val o = parse(it); o != null && o.optString("id") !in drop }
    if (keep.size != lines.size) writeLines(c, keep)
    lines.size - keep.size
  }

  fun clear(c: Context) = synchronized(lock) { writeLines(c, emptyList()) }

  private fun parse(line: String): JSONObject? = try { JSONObject(line) } catch (_: Exception) { null }
}
