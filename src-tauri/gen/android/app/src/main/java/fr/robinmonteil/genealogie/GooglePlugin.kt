package fr.robinmonteil.genealogie

import android.accounts.Account
import android.app.Activity
import android.os.Build
import android.provider.Settings
import android.view.WindowManager
import androidx.activity.result.ActivityResult
import androidx.activity.result.IntentSenderRequest
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope

@InvokeArg
class AutoriserArgs {
  var email: String? = null
  var interactif: Boolean = false
  var perime: String? = null
}

@InvokeArg
class EveilArgs {
  var actif: Boolean = false
}

/** Compte Google du téléphone (appelé par src-tauri/src/google_android.rs). */
@TauriPlugin
class GooglePlugin(private val activity: Activity) : Plugin(activity) {
  private val client by lazy { Identity.getAuthorizationClient(activity) }

  @Command
  fun autoriser(invoke: Invoke) {
    try {
      val args = invoke.parseArgs(AutoriserArgs::class.java)
      if (GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(activity) != ConnectionResult.SUCCESS) {
        invoke.reject("Les services Google Play de ce téléphone manquent ou sont à mettre à jour : la synchronisation par Google Drive en a besoin.")
        return
      }
      val perime = args.perime
      if (perime == null) {
        demander(invoke, args)
      } else {
        // sans cela, les services Google redonneraient le même jeton
        client.clearToken(ClearTokenRequest.builder().setToken(perime).build())
          .addOnCompleteListener { demander(invoke, args) }
      }
    } catch (e: Exception) {
      echec(invoke, e)
    }
  }

  private fun demander(invoke: Invoke, args: AutoriserArgs) {
    try {
      val request = AuthorizationRequest.builder().setRequestedScopes(listOf(Scope(DRIVE_FILE)))
      if (args.interactif) request.setPrompt(AuthorizationRequest.Prompt.SELECT_ACCOUNT)
      args.email?.let { request.setAccount(Account(it, "com.google")) }
      client.authorize(request.build())
        .addOnSuccessListener { result ->
          val window = result.pendingIntent
          if (!result.hasResolution() || window == null) {
            repondre(invoke, result)
          } else if (args.interactif) {
            try {
              startIntentSenderForResult(invoke, IntentSenderRequest.Builder(window).build(), "accorde")
            } catch (e: Exception) {
              echec(invoke, e)
            }
          } else {
            invoke.reject("Accord à redemander.", "reconnexion")
          }
        }
        .addOnFailureListener { echec(invoke, it) }
    } catch (e: Exception) {
      echec(invoke, e)
    }
  }

  @ActivityCallback
  fun accorde(invoke: Invoke, result: ActivityResult) {
    try {
      repondre(invoke, client.getAuthorizationResultFromIntent(result.data))
    } catch (e: Exception) {
      echec(invoke, e)
    }
  }

  private fun repondre(invoke: Invoke, result: AuthorizationResult) {
    val token = result.accessToken
    if (token == null || DRIVE_FILE !in result.grantedScopes) {
      invoke.reject("L’accès à Google Drive n’a pas été accordé.")
    } else {
      valeur(invoke, token)
    }
  }

  private fun echec(invoke: Invoke, e: Exception) {
    val code = (e as? ApiException)?.statusCode
    invoke.reject(
      when (code) {
        CommonStatusCodes.CANCELED -> "Connexion à Google annulée."
        CommonStatusCodes.NETWORK_ERROR, CommonStatusCodes.TIMEOUT ->
          "Impossible de joindre Google Drive. Vérifiez la connexion à Internet."
        CommonStatusCodes.DEVELOPER_ERROR ->
          "Google ne reconnaît pas encore cette application sur téléphone : son accès « Android » reste à créer dans la console Google."
        else -> "Google a refusé la connexion (${e.message ?: "erreur $code"})."
      }
    )
  }

  @Command
  fun nom(invoke: Invoke) {
    val donne = if (Build.VERSION.SDK_INT >= 25) {
      Settings.Global.getString(activity.contentResolver, Settings.Global.DEVICE_NAME)
    } else {
      null
    }
    valeur(invoke, donne ?: Build.MODEL ?: "")
  }

  @Command
  fun eveil(invoke: Invoke) {
    val actif = invoke.parseArgs(EveilArgs::class.java).actif
    activity.runOnUiThread {
      if (actif) {
        activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      } else {
        activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      }
      invoke.resolve()
    }
  }

  private fun valeur(invoke: Invoke, value: String) {
    invoke.resolve(JSObject().apply { put("value", value) })
  }

  private companion object {
    /** Le même droit que sur ordinateur : seulement les fichiers créés par l'application. */
    const val DRIVE_FILE = "https://www.googleapis.com/auth/drive.file"
  }
}
