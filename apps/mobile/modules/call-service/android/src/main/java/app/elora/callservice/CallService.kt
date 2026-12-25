package app.elora.callservice

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Android silences an app's microphone a few seconds after the person leaves it, unless a service like this one is
 * running and a notification says so. It only runs during a call and does nothing with the sound itself.
 */
class CallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val channel = intent?.getStringExtra(CHANNEL_NAME) ?: "Calls"
    getSystemService(NotificationManager::class.java)
      .createNotificationChannel(NotificationChannel(CHANNEL, channel, NotificationManager.IMPORTANCE_LOW))
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val notification = Notification.Builder(this, CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_phone_call)
      .setContentTitle(intent?.getStringExtra(TITLE))
      .setContentText(intent?.getStringExtra(TEXT))
      .setCategory(Notification.CATEGORY_CALL)
      .setContentIntent(open)
      .setOngoing(true)
      .build()
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      else startForeground(ID, notification)
    } catch (e: Exception) { // Android refuses if the microphone isn't allowed or the app has already been left
      stopSelf()
    }
    return START_NOT_STICKY
  }

  /** Swiping the app away ends the call, so the microphone must stop too. */
  override fun onTaskRemoved(rootIntent: Intent?) = stopSelf()

  companion object {
    const val TITLE = "title"
    const val TEXT = "text"
    const val CHANNEL_NAME = "channel"
    private const val CHANNEL = "ongoing-call"
    private const val ID = 4101
  }
}
