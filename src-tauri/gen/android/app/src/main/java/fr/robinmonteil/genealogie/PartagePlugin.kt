package fr.robinmonteil.genealogie

import android.app.Activity
import android.content.ClipData
import android.content.Intent
import androidx.core.content.FileProvider
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.Plugin
import java.io.File

@InvokeArg
class PartageArgs {
  lateinit var path: String
  lateinit var mime: String
  lateinit var title: String
}

/** Menu « Partager » du téléphone pour un fichier du cache (appelé par src-tauri/src/share.rs). */
@TauriPlugin
class PartagePlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun partager(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(PartageArgs::class.java)
      val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", File(args.path))
      val send = Intent(Intent.ACTION_SEND).apply {
        type = args.mime
        putExtra(Intent.EXTRA_STREAM, uri)
        putExtra(Intent.EXTRA_SUBJECT, args.title)
        // sans clipData, le menu lui-même n'a pas le droit de lire le fichier
        clipData = ClipData.newRawUri(args.title, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(Intent.createChooser(send, args.title))
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject("Le menu « Partager » n’a pas pu s’ouvrir : ${e.message}")
    }
  }
}
