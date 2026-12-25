package app.elora.callservice

import android.content.Intent
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CallServiceModule : Module() {
  private val context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("CallService")
    Function("start") { title: String, text: String, channel: String ->
      context.startForegroundService(
        Intent(context, CallService::class.java).putExtra(CallService.TITLE, title)
          .putExtra(CallService.TEXT, text).putExtra(CallService.CHANNEL_NAME, channel)
      )
      Unit
    }
    Function("stop") { context.stopService(Intent(context, CallService::class.java)) }
  }
}
