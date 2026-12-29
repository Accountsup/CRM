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
import android.provider.MediaStore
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
        const val ACTION_SYNC_DONE = "com.amancrm.app.SYNC_DONE"
        const val EXTRA_STATUS = "status"
        var currentStatus: String = "Disconnected"
    }

    private lateinit var prefs: SecurePrefs
    private lateinit var wsManager: WebSocketManager
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(30, java.util.concurrent.TimeUnit.SECONDS)
        .writeTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
        .readTimeout(90, java.util.concurrent.TimeUnit.SECONDS)
        .build()
    private val handler = Handler(Looper.getMainLooper())
    private var lastCallRequestId: Int = -1
    private var activeRequestUid: String = ""
    private var wasOffhook: Boolean = false
    private var wasAnyCallActive: Boolean = false
    private var lastCallTimestamp: Long = 0L
    private val uploadedFiles = HashSet<String>()
    private var telephonyManager: TelephonyManager? = null
    private var telephonyCallback: Any? = null
    private var phoneStateListener: PhoneStateListener? = null
    private var callStateRegistered: Boolean = false
    private val uploadedUris = HashSet<String>()
    private val recPrefs by lazy { getSharedPreferences("mo_crm_uploaded_recs", Context.MODE_PRIVATE) }
    @Volatile
    private var isSweepingRecordings: Boolean = false

    private fun isRecUploaded(key: String): Boolean {
        val set = recPrefs.getStringSet("keys", emptySet()) ?: emptySet()
        return set.contains(key) || uploadedUris.contains(key) || uploadedFiles.contains(key)
    }

    private fun markRecUploaded(key: String) {
        uploadedUris.add(key)
        val current = HashSet(recPrefs.getStringSet("keys", emptySet()) ?: emptySet())
        current.add(key)
        recPrefs.edit().putStringSet("keys", current).apply()
    }

    private val AUDIO_EXTS = setOf("m4a", "mp3", "amr", "awb", "3gp", "3gpp", "wav", "ogg", "opus", "aac", "mp4")

    private fun isAudioRecordingFile(file: File): Boolean {
        if (!file.isFile || file.length() <= 512L) return false
        val ext = file.extension.lowercase()
        return ext in AUDIO_EXTS
    }

    private fun sanitizeFileName(raw: String): String {
        return raw.replace(Regex("[^A-Za-z0-9._-]"), "_").take(120).ifEmpty { "call_rec.m4a" }
    }

    private fun isLikelyCallRecording(name: String, relPath: String): Boolean {
        val lp = relPath.lowercase()
        // Exclude messaging voice notes & ringtones
        if (lp.contains("whatsapp") || lp.contains("telegram") || lp.contains("ringtone") || lp.contains("notification") || lp.contains("alarm")) {
            return false
        }
        val ln = name.lowercase()
        if (ln.endsWith(".tmp") || ln.endsWith(".part")) return false
        val ext = ln.substringAfterLast('.', "")
        if (ext.isNotEmpty() && ext !in AUDIO_EXTS) return false
        if (lp.contains("call") || lp.contains("phonerecord") || lp.contains("sound_rec") || lp.contains("voicerecord") || lp.contains("miui/sound_recorder") || lp.contains("coloros")) {
            return true
        }
        if (ln.contains("call") || ln.contains("rec") || ln.startsWith("call_") || ln.startsWith("record")) {
            return true
        }
        // Also match OEM filenames that contain a phone number + timestamp even without the word "call"
        if (lp.contains("record") || lp.contains("sound") || lp.contains("audio")) {
            val digits = name.replace(Regex("[^0-9]"), "")
            if (digits.length >= 10) return true
        }
        return false
    }

    private fun extractPhoneAndNameFromFile(fileName: String): Pair<String, String> {
        // Strip extension, common OEM prefixes, and trailing date/time stamp like -2612231254 or _20261223_125400
        val base = fileName.substringBeforeLast('.')
            .replace(Regex("^(?i)(call[\\s_-]*recording|call|rec|record)[\\s_-]*"), "")
            .replace(Regex("[-_]\\d{6,14}([-_]\\d{4,6})?$"), "")
            .trim()
        // Handle spaced Indian numbers like "+91 98765 43210" or "98765-43210"
        val phoneMatch = Regex("(\\+?91[\\s-]?)?[6-9]\\d{4}[\\s-]?\\d{5}\\b").find(base)
            ?: Regex("(\\+?91[\\s-]?)?([6-9]\\d{9})\\b").find(base)
            ?: Regex("(\\+?\\d{10,12})").find(base)
        if (phoneMatch != null) {
            val digits = phoneMatch.value.replace(Regex("[^0-9+]"), "")
            return Pair(digits, "")
        }
        // Otherwise treat cleaned stem (e.g. "Akash Amnk1929") as saved contact name
        return Pair("", base)
    }

    private fun oemRecordingFolders(): List<File> {
        val root = Environment.getExternalStorageDirectory()
        return listOf(
            File(root, "Recordings/Call"),
            File(root, "Recordings/Record/Call"),
            File(root, "Recordings/Call Recordings"),
            File(root, "Recordings/PhoneRecord"),
            File(root, "Recordings/Voice Recorder"),
            File(root, "Recordings/Standard Recordings"),
            File(root, "MIUI/sound_recorder/call_rec"),
            File(root, "SoundRecorder/CallRec"),
            File(root, "SoundRecorder/Call"),
            File(root, "ColorOS/SoundRecorder/Call"),
            File(root, "Voice Recorder/Call"),
            File(root, "CallRecordings"),
            File(root, "CallRecord"),
            File(root, "PhoneRecord"),
            File(root, "Sounds/CallRecordings"),
            File(root, "Sounds/CallRecord"),
            File(root, "Sounds/Call"),
            File(root, "Record/Call"),
            File(root, "Record/PhoneRecord"),
            File(root, "Music/Recordings/Call Recordings"),
            File(root, "Music/Recordings/Call"),
            File(root, "Music/Record/Call"),
            File(root, "Music/CallRecordings"),
            File(root, "Audio/Call"),
            File(root, "Download/Call"),
            File(root, "DCIM/Call")
        )
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(1, buildNotification("Connecting to MO CRM..."))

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
                registerCallStateObserver()
                placeCall(phoneNumber)
                if (!callStateRegistered) {
                    // Fallback: still scan for recording if READ_PHONE_STATE wasn't granted
                    handler.postDelayed({ scheduleRecordingScan() }, 20_000)
                }
            },
            onEndCall = { _ ->
                endActiveCall()
            },
            onFollowupReminder = { name, phone, date, time, remarks ->
                // Schedule a local Android alarm 5 minutes before the callback time (IST)
                scheduleFiveMinCallbackAlarm(name, phone, date, time, remarks)
                val nm = getSystemService(NotificationManager::class.java)
                val notif = NotificationCompat.Builder(this, CHANNEL_ID)
                    .setContentTitle("Callback Scheduled: $name")
                    .setContentText("$phone • $date ${time.ifEmpty { "" }} — $remarks")
                    .setSmallIcon(android.R.drawable.ic_menu_call)
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .build()
                nm.notify((System.currentTimeMillis() % 100000).toInt(), notif)
            },
            onWhatsAppSend = { phoneNumber, message ->
                openWhatsAppChat(phoneNumber, message)
            }
        )
        registerCallStateObserver()
    }

    @Suppress("DEPRECATION")
    private fun registerCallStateObserver() {
        if (callStateRegistered) return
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
        callStateRegistered = true
    }

    private fun handlePhoneState(state: Int) {
        when (state) {
            TelephonyManager.CALL_STATE_RINGING -> {
                wasAnyCallActive = true
            }
            TelephonyManager.CALL_STATE_OFFHOOK -> {
                wasAnyCallActive = true
                if (activeRequestUid.isNotEmpty() && !wasOffhook) {
                    wasOffhook = true
                    wsManager.sendEvent("CALL_CONNECTED", activeRequestUid)
                }
            }
            TelephonyManager.CALL_STATE_IDLE -> {
                if (activeRequestUid.isNotEmpty() && wasOffhook) {
                    wasOffhook = false
                    wasAnyCallActive = false
                    val uid = activeRequestUid
                    val targetCallId = lastCallRequestId
                    activeRequestUid = ""
                    wsManager.sendEvent("CALL_ENDED", uid)
                    // Wait ~2.2s for Android to write real CallLog duration, then report it & sync recent calls
                    handler.postDelayed({
                        reportExactDurationAndSyncLogs(targetCallId)
                    }, 2_200)
                    scheduleRecordingScan()
                } else if (wasAnyCallActive) {
                    // Direct phone call / incoming / missed call outside CRM: sync CallLog & recordings immediately!
                    wasAnyCallActive = false
                    handler.postDelayed({
                        reportExactDurationAndSyncLogs(-1)
                    }, 2_200)
                    handler.postDelayed({
                        sweepAllCallRecordings()
                    }, 4_500)
                }
            }
        }
    }

    private fun scheduleFiveMinCallbackAlarm(
        name: String,
        phone: String,
        dateStr: String,
        timeStr: String,
        remarks: String
    ) {
        if (dateStr.isEmpty() || timeStr.isEmpty()) return
        try {
            val sdf = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.US)
            sdf.timeZone = java.util.TimeZone.getTimeZone("Asia/Kolkata")
            val targetDt = sdf.parse("$dateStr ${timeStr.take(5)}") ?: return
            val alarmTimeMs = targetDt.time - (5L * 60L * 1000L) // 5 minutes before
            if (alarmTimeMs <= System.currentTimeMillis()) return

            val am = getSystemService(Context.ALARM_SERVICE) as android.app.AlarmManager
            val intent = Intent(this, FollowUpAlarmReceiver::class.java).apply {
                putExtra("customer_name", name)
                putExtra("phone_number", phone)
                putExtra("remarks", remarks)
            }
            val reqCode = (dateStr + timeStr + phone).hashCode()
            val pi = android.app.PendingIntent.getBroadcast(
                this,
                reqCode,
                intent,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, alarmTimeMs, pi)
            } else {
                am.setExactAndAllowWhileIdle(android.app.AlarmManager.RTC_WAKEUP, alarmTimeMs, pi)
            }
        } catch (_: Exception) {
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
        registerCallStateObserver()
        if (prefs.deviceToken != null) {
            val shouldForce = intent?.action == "FORCE_RECONNECT" || intent?.action == "RECONNECT"
            val notAlive = currentStatus == "Disconnected" || currentStatus == "Reconnecting..."
            if (shouldForce || notAlive) {
                wsManager.connect()
            }
            // Catch up immediately on any direct/missed/incoming calls made while app was inactive
            handler.postDelayed({ reportExactDurationAndSyncLogs(-1) }, 1_200)
            // Sweep all old & new call recordings sitting in phone storage/MediaStore
            handler.postDelayed({ sweepAllCallRecordings() }, 3_500)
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

    private fun openWhatsAppChat(phoneNumber: String, message: String) {
        val url = "https://wa.me/$phoneNumber?text=${Uri.encode(message)}"
        val waIntent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            setPackage("com.whatsapp")
        }
        try {
            startActivity(waIntent)
        } catch (_: Exception) {
            try {
                waIntent.setPackage("com.whatsapp.w4b")
                startActivity(waIntent)
            } catch (_: Exception) {
                waIntent.setPackage(null)
                startActivity(waIntent)
            }
        }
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
        // 1. Primary: Query MediaStore (works on Android 10-16 with Scoped Storage & all OEM recorders)
        if (scanMediaStoreForRecording(targetCallId)) return true

        // 2. Fallback: Direct folder scan covering all major Android OEMs (Vivo, Oppo, Realme, Xiaomi, Samsung, OnePlus, Moto)
        val minTimestampMs = lastCallTimestamp - 10_000L
        for (dir in oemRecordingFolders()) {
            if (!dir.exists() || !dir.isDirectory) continue
            val files = dir.listFiles()?.filter {
                isAudioRecordingFile(it) && it.lastModified() >= minTimestampMs && !uploadedFiles.contains(it.absolutePath)
            }?.sortedByDescending { it.lastModified() } ?: continue

            val newest = files.firstOrNull() ?: continue
            uploadRecordingFile(targetCallId, newest, attempt = 1, trackingKey = newest.absolutePath)
            return true
        }
        return false
    }

    private fun scanMediaStoreForRecording(targetCallId: Int): Boolean {
        val hasPerm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED
        } else {
            ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
        }
        if (!hasPerm) return false

        val minDateSec = (lastCallTimestamp / 1000L) - 10L
        val projection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            arrayOf(
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.DISPLAY_NAME,
                MediaStore.Audio.Media.DATE_MODIFIED,
                MediaStore.Audio.Media.SIZE,
                MediaStore.Audio.Media.RELATIVE_PATH
            )
        } else {
            arrayOf(
                MediaStore.Audio.Media._ID,
                MediaStore.Audio.Media.DISPLAY_NAME,
                MediaStore.Audio.Media.DATE_MODIFIED,
                MediaStore.Audio.Media.SIZE
            )
        }
        val selection = "${MediaStore.Audio.Media.DATE_MODIFIED} >= ? AND ${MediaStore.Audio.Media.SIZE} > 0"
        val selectionArgs = arrayOf(minDateSec.toString())
        val sortOrder = "${MediaStore.Audio.Media.DATE_MODIFIED} DESC"

        return try {
            contentResolver.query(
                MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                projection, selection, selectionArgs, sortOrder
            )?.use { cursor ->
                val idIdx = cursor.getColumnIndex(MediaStore.Audio.Media._ID)
                val nameIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DISPLAY_NAME)
                val pathIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    cursor.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH)
                } else -1
                while (cursor.moveToNext()) {
                    val id = if (idIdx >= 0) cursor.getLong(idIdx) else continue
                    val name = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "call_recording.m4a" else "call_recording.m4a"
                    val relPath = if (pathIdx >= 0) cursor.getString(pathIdx) ?: "" else ""
                    if (!isLikelyCallRecording(name, relPath)) continue

                    val uri = Uri.withAppendedPath(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id.toString())
                    val uriKey = uri.toString()
                    if (uploadedUris.contains(uriKey)) continue

                    val tempFile = File(cacheDir, "rec_${targetCallId}_${sanitizeFileName(name)}")
                    contentResolver.openInputStream(uri)?.use { input ->
                        tempFile.outputStream().use { output -> input.copyTo(output) }
                    }
                    if (tempFile.exists() && tempFile.length() > 512L) {
                        uploadRecordingFile(targetCallId, tempFile, attempt = 1, trackingKey = uriKey)
                        return@use true
                    }
                }
                false
            } ?: false
        } catch (_: Exception) {
            false
        }
    }

    private fun uploadRecordingFile(callReqId: Int, file: File, attempt: Int, trackingKey: String = "") {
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
                    handler.postDelayed({ uploadRecordingFile(callReqId, file, attempt + 1, trackingKey) }, 5_000)
                } else {
                    if (file.parentFile == cacheDir) file.delete()
                    reportRecordingStatus(callReqId, "Failed", e.message ?: "Upload failed")
                }
            }

            override fun onResponse(call: Call, response: Response) {
                val ok = response.isSuccessful
                val code = response.code
                response.close()
                if (ok) {
                    if (trackingKey.isNotEmpty()) {
                        markRecUploaded(trackingKey)
                        uploadedFiles.add(trackingKey)
                    }
                    if (file.parentFile == cacheDir) file.delete()
                } else if (attempt < 3 && code >= 500) {
                    handler.postDelayed({ uploadRecordingFile(callReqId, file, attempt + 1, trackingKey) }, 5_000)
                } else {
                    if (file.parentFile == cacheDir) file.delete()
                    reportRecordingStatus(callReqId, "Failed", "Server rejected recording (HTTP $code)")
                }
            }
        })
    }

    private fun sweepAllCallRecordings() {
        val token = prefs.deviceToken ?: return
        if (isSweepingRecordings) return
        isSweepingRecordings = true
        Thread {
            try {
                var uploadedCount = 0
                val maxPerSweep = 30

                // 1. Scan ALL call recordings in MediaStore (old & new)
                val hasPerm = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_AUDIO) == PackageManager.PERMISSION_GRANTED
                } else {
                    ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED
                }
                if (hasPerm) {
                    val projection = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        arrayOf(
                            MediaStore.Audio.Media._ID,
                            MediaStore.Audio.Media.DISPLAY_NAME,
                            MediaStore.Audio.Media.DATE_MODIFIED,
                            MediaStore.Audio.Media.SIZE,
                            MediaStore.Audio.Media.RELATIVE_PATH
                        )
                    } else {
                        arrayOf(
                            MediaStore.Audio.Media._ID,
                            MediaStore.Audio.Media.DISPLAY_NAME,
                            MediaStore.Audio.Media.DATE_MODIFIED,
                            MediaStore.Audio.Media.SIZE
                        )
                    }
                    contentResolver.query(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        projection,
                        "${MediaStore.Audio.Media.SIZE} > 0",
                        null,
                        "${MediaStore.Audio.Media.DATE_MODIFIED} DESC"
                    )?.use { cursor ->
                        val idIdx = cursor.getColumnIndex(MediaStore.Audio.Media._ID)
                        val nameIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DISPLAY_NAME)
                        val modIdx = cursor.getColumnIndex(MediaStore.Audio.Media.DATE_MODIFIED)
                        val pathIdx = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                            cursor.getColumnIndex(MediaStore.Audio.Media.RELATIVE_PATH)
                        } else -1
                        while (cursor.moveToNext() && uploadedCount < maxPerSweep) {
                            val id = if (idIdx >= 0) cursor.getLong(idIdx) else continue
                            val name = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "call_recording.m4a" else "call_recording.m4a"
                            val relPath = if (pathIdx >= 0) cursor.getString(pathIdx) ?: "" else ""
                            if (!isLikelyCallRecording(name, relPath)) continue

                            val uri = Uri.withAppendedPath(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, id.toString())
                            val uriKey = "uri:$uri"
                            if (isRecUploaded(uriKey)) continue

                            val modSec = if (modIdx >= 0) cursor.getLong(modIdx) else (System.currentTimeMillis() / 1000L)
                            val tempFile = File(cacheDir, "auto_${id}_${sanitizeFileName(name)}")
                            try {
                                contentResolver.openInputStream(uri)?.use { input ->
                                    tempFile.outputStream().use { output -> input.copyTo(output) }
                                }
                                if (tempFile.exists() && tempFile.length() > 512L) {
                                    if (uploadRecordingAutoSync(token, tempFile, name, modSec * 1000L)) {
                                        markRecUploaded(uriKey)
                                        uploadedCount++
                                    }
                                }
                            } finally {
                                if (tempFile.exists()) tempFile.delete()
                            }
                        }
                    }
                }

                // 2. Fallback: direct OEM folder scan (old & new files)
                if (uploadedCount < maxPerSweep) {
                    for (dir in oemRecordingFolders()) {
                        if (!dir.exists() || !dir.isDirectory) continue
                        val files = dir.listFiles()?.filter { isAudioRecordingFile(it) }
                            ?.sortedByDescending { it.lastModified() } ?: continue
                        for (f in files) {
                            if (uploadedCount >= maxPerSweep) break
                            val key = "file:${f.absolutePath}:${f.length()}"
                            if (isRecUploaded(key)) continue
                            if (uploadRecordingAutoSync(token, f, f.name, f.lastModified())) {
                                markRecUploaded(key)
                                uploadedCount++
                            }
                        }
                    }
                }
                // Continue automatically if this batch hit the cap (catches up older recordings in background)
                if (uploadedCount >= maxPerSweep) {
                    handler.postDelayed({ sweepAllCallRecordings() }, 30_000)
                }
            } catch (_: Exception) {
            } finally {
                isSweepingRecordings = false
            }
        }.start()
    }

    private fun uploadRecordingAutoSync(token: String, file: File, origName: String, timestampMs: Long): Boolean {
        return try {
            val (phone, contactName) = extractPhoneAndNameFromFile(origName)
            val body = MultipartBody.Builder()
                .setType(MultipartBody.FORM)
                .addFormDataPart("file", origName, file.asRequestBody("audio/*".toMediaType()))
                .addFormDataPart("phone_number", phone)
                .addFormDataPart("contact_name", contactName)
                .addFormDataPart("timestamp_ms", timestampMs.toString())
                .build()
            val req = Request.Builder()
                .url("${prefs.serverUrl}/api/calls/recording-auto")
                .addHeader("Authorization", "Bearer $token")
                .post(body)
                .build()
            httpClient.newCall(req).execute().use { resp -> resp.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    private fun reportExactDurationAndSyncLogs(targetCallId: Int) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CALL_LOG) != PackageManager.PERMISSION_GRANTED) return
        Thread {
            try {
                val callsArr = org.json.JSONArray()
                var matchedDuration: Int? = null
                var matchedType: String? = null
                val minTimeMs = lastCallTimestamp - 15_000L

                contentResolver.query(
                    android.provider.CallLog.Calls.CONTENT_URI,
                    arrayOf(
                        android.provider.CallLog.Calls.CACHED_NAME,
                        android.provider.CallLog.Calls.NUMBER,
                        android.provider.CallLog.Calls.TYPE,
                        android.provider.CallLog.Calls.DATE,
                        android.provider.CallLog.Calls.DURATION
                    ),
                    null, null, "${android.provider.CallLog.Calls.DATE} DESC"
                )?.use { cursor ->
                    val nameIdx = cursor.getColumnIndex(android.provider.CallLog.Calls.CACHED_NAME)
                    val numIdx = cursor.getColumnIndex(android.provider.CallLog.Calls.NUMBER)
                    val typeIdx = cursor.getColumnIndex(android.provider.CallLog.Calls.TYPE)
                    val dateIdx = cursor.getColumnIndex(android.provider.CallLog.Calls.DATE)
                    val durIdx = cursor.getColumnIndex(android.provider.CallLog.Calls.DURATION)
                    while (cursor.moveToNext() && callsArr.length() < 30) {
                        val cName = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "" else ""
                        val num = if (numIdx >= 0) cursor.getString(numIdx)?.trim() ?: "" else ""
                        val typeInt = if (typeIdx >= 0) cursor.getInt(typeIdx) else android.provider.CallLog.Calls.OUTGOING_TYPE
                        val dateMs = if (dateIdx >= 0) cursor.getLong(dateIdx) else System.currentTimeMillis()
                        val durSec = if (durIdx >= 0) cursor.getInt(durIdx) else 0
                        val typeStr = when (typeInt) {
                            android.provider.CallLog.Calls.INCOMING_TYPE -> "Incoming"
                            android.provider.CallLog.Calls.MISSED_TYPE -> "Missed"
                            else -> "Outgoing"
                        }
                        if (matchedDuration == null && dateMs >= minTimeMs) {
                            matchedDuration = durSec
                            matchedType = typeStr
                        }
                        if (num.length >= 7) {
                            callsArr.put(JSONObject().apply {
                                put("name", cName)
                                put("phone", num)
                                put("call_type", typeStr)
                                put("timestamp_ms", dateMs)
                                put("duration_sec", durSec)
                            })
                        }
                    }
                }

                // 1. Report exact CallLog duration for this CRM call request
                val devToken = prefs.deviceToken
                if (targetCallId > 0 && matchedDuration != null && !devToken.isNullOrEmpty()) {
                    val durBody = JSONObject().apply {
                        put("duration_seconds", matchedDuration)
                        if (matchedType != null) put("call_type", matchedType)
                    }
                    val req = Request.Builder()
                        .url("${prefs.serverUrl}/api/calls/$targetCallId/duration")
                        .addHeader("Authorization", "Bearer $devToken")
                        .post(durBody.toString().toRequestBody("application/json".toMediaType()))
                        .build()
                    httpClient.newCall(req).execute().close()
                }

                // 2. Sync recent phone call logs (use permanent device_token first so JWT expiry never blocks sync)
                val syncToken = devToken?.takeIf { it.isNotEmpty() } ?: prefs.jwtToken
                if (callsArr.length() > 0 && !syncToken.isNullOrEmpty()) {
                    val syncBody = JSONObject().apply {
                        put("contacts", org.json.JSONArray())
                        put("call_logs", callsArr)
                    }
                    val syncReq = Request.Builder()
                        .url("${prefs.serverUrl}/api/leads/sync-phone")
                        .addHeader("Authorization", "Bearer $syncToken")
                        .post(syncBody.toString().toRequestBody("application/json".toMediaType()))
                        .build()
                    httpClient.newCall(syncReq).execute().use { resp ->
                        if (resp.isSuccessful) {
                            sendBroadcast(Intent(ACTION_SYNC_DONE))
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }.start()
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
                "MO CRM Call Service",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                (telephonyCallback as? TelephonyCallback)?.let {
                    telephonyManager?.unregisterTelephonyCallback(it)
                }
            } else {
                @Suppress("DEPRECATION")
                phoneStateListener?.let {
                    telephonyManager?.listen(it, PhoneStateListener.LISTEN_NONE)
                }
            }
        } catch (_: Exception) {}
        wsManager.disconnect()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
