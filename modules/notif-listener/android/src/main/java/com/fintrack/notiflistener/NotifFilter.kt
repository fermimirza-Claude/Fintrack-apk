package com.fintrack.notiflistener

/**
 * First gate, applied before anything is written to storage. Text without a rupiah amount and
 * one-time codes are dropped here, so they never leave memory. Keep in sync with isOtpText()
 * in src/domain/notifParser.ts.
 */
object NotifFilter {
  private val AMOUNT = Regex("""(?:\brp|\bidr)\.?\s*\d[\d.,]*""", RegexOption.IGNORE_CASE)
  // Statement style without "Rp": "TRSF E-BANKING DB 24/09 250000.00", "TRK 50000 TGL 24/09".
  private val BARE_AMOUNT = Regex(
    """\b(?:trk|trsf[^\n\d]{0,30})\s*(?:\d{1,2}/\d{1,2}\s+)?\d[\d.,]{3,}""", RegexOption.IGNORE_CASE,
  )
  private const val CODE_WORD =
    """(?:otp|one[\s-]?time|kode\s+(?:verifikasi|otentikasi|autentikasi|rahasia|keamanan|konfirmasi)|verification\s+code|security\s+code)"""
  private val OTP = Regex(
    """\b$CODE_WORD\b\D{0,40}\b\d{4,8}\b|\b\d{4,8}\b\D{0,40}\b$CODE_WORD\b""",
    RegexOption.IGNORE_CASE,
  )

  fun shouldKeep(text: String): Boolean =
    (AMOUNT.containsMatchIn(text) || BARE_AMOUNT.containsMatchIn(text)) && !OTP.containsMatchIn(BARE_AMOUNT.replace(AMOUNT.replace(text, " "), " "))
}
