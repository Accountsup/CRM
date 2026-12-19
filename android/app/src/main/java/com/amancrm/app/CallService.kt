package com.amancrm.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.telecom.TelecomManager
import android.telephony.PhoneStateListener
import android.telephony.TelephonyCallback
import android.telephony.TelephonyManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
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
    private var activeRequestUid: String = ""
    private var wasOffhook: Boolean = false
    private var lastCallTimestamp: Long = 0L
    private val uploadedFiles = HashSet<String>()
    private var telephonyManager: TelephonyManager? = null
    private var telephonyCallback: Any? = null
    private var phoneStateListener: PhoneStateListener? = null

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
            onCallRequest = { reqId, callReqId, _, phoneNumber ->
                activeRequestUid = reqId
                lastCallRequestId = callReqId
                wasOffhook = false
                lastCallTimestamp = System.currentTimeMillis()
                placeCall(phoneNumber)
            },
            onEndCall = { _ ->
                endActiveCall()
            }
        )
        registerCallStateObserver()
        wsManager.connect()
    }

    @Suppress("DEPRECATION")
    private fun registerCallStateObserver() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) != PackageManager.PERMISSION_GRANTED) return
        telephonyManager = getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val cb = object : TelephonyCallback(), TelephonyCallback.CallStateListener {
                override fun onCallStateChanged(state: Int) {
                    handlePhoneState(state)
                }
            }
            telephonyCallback = cb
            telephonyManager?.registerTelephonyCallback(mainExecutor, cb)
        } else {
            val listener = object : PhoneStateListener() {
                override fun onCallStateChanged(state: Int, phoneNumber: String?) {
                    handlePhoneState(state)
                }
            }
            phoneStateListener = listener
            telephonyManager?.listen(listener, PhoneStateListener.LISTEN_CALL_STATE)
        }
    }

    private fun handlePhoneState(state: Int) {
        if (activeRequestUid.isEmpty()) return
        when (state) {
            TelephonyManager.CALL_STATE_OFFHOOK -> {
                if (!wasOffhook) {
                    wasOffhook = true
                    wsManager.sendEvent("CALL_CONNECTED", activeRequestUid)
                }
            }
            TelephonyManager.CALL_STATE_IDLE -> {
                if (wasOffhook) {
                    wasOffhook = false
                    val uid = activeRequestUid
                    activeRequestUid = ""
                    wsManager.sendEvent("CALL_ENDED", uid)
                    scheduleRecordingScan()
                }
            }
        }
    }

    private fun endActiveCall() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.ANSWER_PHONE_CALLS) == PackageManager.PERMISSION_GRANTED
        ) {
            val tm = getSystemService(Context.TELECOM_SERVICE) as TelecomManager
            @Suppress("DEPRECATION")
            tm.endCall()
        }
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
        val targetCallId = lastCallRequestId
        if (targetCallId <= 0) return
        reportRecordingStatus(targetCallId, "Processing", null)
        var attempts = 0
        val runnable = object : Runnable {
            override fun run() {
                attempts++
                if (scanAndUploadNewRecording(targetCallId)) return
                if (attempts >= 12) {
                    reportRecordingStatus(targetCallId, "Not Available", "No recording file found on device")
                    return
                }
                handler.postDelayed(this, 5_000)
            }
        }
        handler.postDelayed(runnable, 3_000)
    }

    private fun scanAndUploadNewRecording(targetCallId: Int): Boolean {
        val root = Environment.getExternalStorageDirectory()
        val folders = listOf(
            File(root, "Recordings/Call"),
            File(root, "Recordings/Record/Call"),
            File(root, "MIUI/sound_recorder/call_rec"),
            File(root, "CallRecordings"),
            File(root, "Sounds/CallRecordings"),
            File(root, "Record/Call"),
            File(root, "Music/Recordings/Call Recordings")
        )
        for (dir in folders) {
            if (!dir.exists() || !dir.isDirectory) continue
            val files = dir.listFiles()?.filter {
                it.isFile && it.length() > 0 && it.lastModified() >= lastCallTimestamp && !uploadedFiles.contains(it.absolutePath)
            }?.sortedByDescending { it.lastModified() } ?: continue

            val newest = files.firstOrNull() ?: continue
            uploadedFiles.add(newest.absolutePath)
            uploadRecordingFile(targetCallId, newest, attempt = 1)
            return true
        }
        return false
    }

    private fun uploadRecordingFile(callReqId: Int, file: File, attempt: Int) {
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
            override fun onFailure(call: Call, e: IOException) {
                if (attempt < 3) {
                    handler.postDelayed({ uploadRecordingFile(callReqId, file, attempt + 1) }, 5_000)
                } else {
                    reportRecordingStatus(callReqId, "Failed", e.message ?: "Upload failed")
                }
            }

            override fun onResponse(call: Call, response: Response) {
                val ok = response.isSuccessful
                val code = response.code
                response.close()
                if (!ok) {
                    if (attempt < 3 && code >= 500) {
                        handler.postDelayed({ uploadRecordingFile(callReqId, file, attempt + 1) }, 5_000)
                    } else {
                        reportRecordingStatus(callReqId, "Failed", "Server rejected recording (HTTP $code)")
                    }
                }
            }
        })
    }

    private fun reportRecordingStatus(callReqId: Int, status: String, error: String?) {
        val token = prefs.deviceToken ?: return
        val json = JSONObject().apply {
            put("status", status)
            if (error != null) put("error", error)
        }
        val req = Request.Builder()
            .url("${prefs.serverUrl}/api/calls/$callReqId/recording-status")
            .addHeader("Authorization", "Bearer $token")
            .post(json.toString().toRequestBody("application/json".toMediaType()))
            .build()
        httpClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {}
            override fun onResponse(call: Call, response: Response) { response.close() }
        })
    }

    private fun buildNotification(text: String): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("MO CRM")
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
