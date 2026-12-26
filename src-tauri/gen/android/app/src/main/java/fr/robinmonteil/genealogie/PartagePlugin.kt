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

@InvokeArg
class InstallerArgs {
  lateinit var path: String
}

/** Menu « Partager » et installation d'une mise à jour, pour un fichier du cache (appelé par src-tauri/src/share.rs). */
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

  /** Android demande lui-même, la première fois, d'autoriser l'application à en installer, puis vérifie la signature. */
  @Command
  fun installer(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(InstallerArgs::class.java)
      val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", File(args.path))
      val view = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      activity.startActivity(view)
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject("L’installation n’a pas pu s’ouvrir : ${e.message}")
    }
  }
}
