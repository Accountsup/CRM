package com.amancrm.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class CallService : Service() {

    companion object {
        const val CHANNEL_ID = "aman_crm_call_service"
        const val ACTION_STATUS = "com.amancrm.app.STATUS_UPDATE"
        const val EXTRA_STATUS = "status"
        var currentStatus: String = "Disconnected"
    }

    private lateinit var prefs: SecurePrefs
    private lateinit var wsManager: WebSocketManager

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(1, buildNotification("Connecting to AMAN CRM..."))

        prefs = SecurePrefs(this)
        wsManager = WebSocketManager(
            prefs = prefs,
            onStatusChange = { status ->
                currentStatus = status
                val nm = getSystemService(NotificationManager::class.java)
                nm.notify(1, buildNotification("Status: $status"))
                sendBroadcast(Intent(ACTION_STATUS).putExtra(EXTRA_STATUS, status))
            },
            onCallRequest = { _, _, _, phoneNumber ->
                placeCall(phoneNumber)
            }
        )
        wsManager.connect()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (prefs.deviceToken != null && (currentStatus == "Disconnected" || intent?.action == "RECONNECT")) {
            wsManager.disconnect()
            wsManager.connect()
        }
        return START_STICKY
    }

    private fun placeCall(phoneNumber: String) {
        val hasCallPermission = ContextCompat.checkSelfPermission(
            this, Manifest.permission.CALL_PHONE
        ) == PackageManager.PERMISSION_GRANTED

        val action = if (hasCallPermission) Intent.ACTION_CALL else Intent.ACTION_DIAL
        val intent = Intent(action).apply {
            data = Uri.fromParts("tel", phoneNumber, null)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        startActivity(intent)
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("AMAN CRM")
            .setContentText(text)
            .setSmallIcon(android.R.drawable.ic_menu_call)
            .setOngoing(true)
            .build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "AMAN CRM Call Service",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        wsManager.disconnect()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
