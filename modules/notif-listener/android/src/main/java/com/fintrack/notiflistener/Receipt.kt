package com.fintrack.notiflistener

import android.content.Context
import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

/** Reads the printed text of a receipt photo on the phone itself. The photo is not uploaded. */
internal fun readReceipt(c: Context, uri: String, done: (List<Map<String, Any>>) -> Unit, failed: (Exception) -> Unit) {
  try {
    val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    reader.process(InputImage.fromFilePath(c, Uri.parse(uri)))
      .addOnSuccessListener { reader.close(); done(receiptLines(it)) }
      .addOnFailureListener { reader.close(); failed(it) }
  } catch (e: Exception) { failed(e) }
}

internal fun receiptLines(t: Text): List<Map<String, Any>> = t.textBlocks.flatMap { it.lines }.mapNotNull { l ->
  l.boundingBox?.let { b -> mapOf("text" to l.text, "left" to b.left, "top" to b.top, "right" to b.right, "bottom" to b.bottom) }
}
