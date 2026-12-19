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
import android.os.Environment
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import java.io.File
import java.io.IOException

class CallService : Service() {

    companion object {
        const val CHANNEL_ID = "aman_crm_call_service"
        const val ACTION_STATUS = "com.amancrm.app.STATUS_UPDATE"
        const val EXTRA_STATUS = "status"
        var currentStatus: String = "Disconnected"
    }

    private lateinit var prefs: SecurePrefs
    private lateinit var wsManager: WebSocketManager
    private val httpClient = OkHttpClient()
    private val handler = Handler(Looper.getMainLooper())
    private var lastCallRequestId: Int = -1
    private var lastCallTimestamp: Long = 0L
    private val uploadedFiles = HashSet<String>()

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
            onCallRequest = { _, callReqId, _, phoneNumber ->
                lastCallRequestId = callReqId
                lastCallTimestamp = System.currentTimeMillis()
                placeCall(phoneNumber)
                scheduleRecordingScan()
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

    private fun scheduleRecordingScan() {
        var attempts = 0
        val runnable = object : Runnable {
            override fun run() {
                attempts++
                if (scanAndUploadNewRecording() || attempts >= 12) return
                handler.postDelayed(this, 10_000)
            }
        }
        handler.postDelayed(runnable, 15_000)
    }

    private fun scanAndUploadNewRecording(): Boolean {
        if (lastCallRequestId <= 0) return false
        val root = Environment.getExternalStorageDirectory()
        val folders = listOf(
            File(root, "Recordings/Call"),
            File(root, "Recordings/Record/Call"),
            File(root, "MIUI/sound_recorder/call_rec"),
            File(root, "CallRecordings"),
            File(root, "Sounds/CallRecordings"),
            File(root, "Record/Call")
        )
        for (dir in folders) {
            if (!dir.exists() || !dir.isDirectory) continue
            val files = dir.listFiles()?.filter {
                it.isFile && it.lastModified() >= lastCallTimestamp && !uploadedFiles.contains(it.absolutePath)
            }?.sortedByDescending { it.lastModified() } ?: continue

            val newest = files.firstOrNull() ?: continue
            uploadedFiles.add(newest.absolutePath)
            uploadRecordingFile(lastCallRequestId, newest)
            return true
        }
        return false
    }

    private fun uploadRecordingFile(callReqId: Int, file: File) {
        val token = prefs.deviceToken ?: return
        val body = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart("file", file.name, file.asRequestBody("audio/*".toMediaType()))
            .build()
        val req = Request.Builder()
            .url("${prefs.serverUrl}/api/calls/$callReqId/recording")
            .addHeader("Authorization", "Bearer $token")
            .post(body)
            .build()
        httpClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {}
            override fun onResponse(call: Call, response: Response) { response.close() }
        })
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
