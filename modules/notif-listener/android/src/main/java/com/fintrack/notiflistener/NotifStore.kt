package com.fintrack.notiflistener

import android.content.Context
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

  fun enqueue(c: Context, pkg: String, title: String, text: String, postedAt: Long) = synchronized(lock) {
    val lines = readLines(c)
    // Apps often re-post an unchanged notification; an identical one is queued once.
    val duplicate = lines.any {
      val o = parse(it)
      o != null && o.optString("package") == pkg && o.optString("title") == title &&
        o.optString("text") == text && o.optLong("postedAt") == postedAt
    }
    if (!duplicate) {
      val o = JSONObject()
        .put("id", UUID.randomUUID().toString()).put("package", pkg).put("title", title)
        .put("text", text).put("postedAt", postedAt)
      writeLines(c, (lines + o.toString()).takeLast(MAX_QUEUE))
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

  fun remove(c: Context, ids: List<String>) = synchronized(lock) {
    val drop = ids.toSet()
    writeLines(c, readLines(c).filter { val o = parse(it); o != null && o.optString("id") !in drop })
  }

  fun clear(c: Context) = synchronized(lock) { writeLines(c, emptyList()) }

  private fun parse(line: String): JSONObject? = try { JSONObject(line) } catch (_: Exception) { null }
}
