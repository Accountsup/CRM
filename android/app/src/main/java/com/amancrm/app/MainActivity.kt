package com.amancrm.app

import android.Manifest
import android.content.BroadcastReceiver
import android.content.ContentProviderOperation
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.CallLog
import android.provider.ContactsContract
import android.provider.Settings
import org.json.JSONArray
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.*
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.File
import java.io.IOException

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: SecurePrefs
    private lateinit var wsManager: WebSocketManager
    private val httpClient = OkHttpClient()

    private lateinit var layoutLogin: LinearLayout
    private lateinit var layoutHome: LinearLayout
    private lateinit var etUsername: EditText
    private lateinit var etPassword: EditText
    private lateinit var btnLoginPair: Button
    private lateinit var tvStatus: TextView
    private lateinit var tvStaffInfo: TextView
    private lateinit var tvRecentCalls: TextView
    private lateinit var btnReconnect: Button
    private lateinit var btnLogout: Button
    private lateinit var webViewCrm: WebView

    private val recentCallLog = mutableListOf<String>()

    private val statusReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                CallService.ACTION_STATUS -> {
                    val status = intent.getStringExtra(CallService.EXTRA_STATUS) ?: return
                    tvStatus.text = "Status: $status"
                }
                CallService.ACTION_SYNC_DONE -> {
                    notifyWebCrmSynced()
                }
            }
        }
    }

    private fun notifyWebCrmSynced() {
        runOnUiThread {
            if (::webViewCrm.isInitialized && webViewCrm.visibility == View.VISIBLE) {
                webViewCrm.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('mo-crm:leads-updated'));",
                    null
                )
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        prefs = SecurePrefs(this)

        layoutLogin = findViewById(R.id.layoutLogin)
        layoutHome = findViewById(R.id.layoutHome)
        etUsername = findViewById(R.id.etUsername)
        etPassword = findViewById(R.id.etPassword)
        btnLoginPair = findViewById(R.id.btnLoginPair)
        tvStatus = findViewById(R.id.tvStatus)
        tvStaffInfo = findViewById(R.id.tvStaffInfo)
        tvRecentCalls = findViewById(R.id.tvRecentCalls)
        btnReconnect = findViewById(R.id.btnReconnect)
        btnLogout = findViewById(R.id.btnLogout)
        webViewCrm = findViewById(R.id.webViewCrm)

        webViewCrm.settings.javaScriptEnabled = true
        webViewCrm.settings.domStorageEnabled = true
        webViewCrm.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        webViewCrm.webViewClient = WebViewClient()
        webViewCrm.webChromeClient = android.webkit.WebChromeClient()
        webViewCrm.addJavascriptInterface(AndroidBridge(), "AndroidBridge")

        wsManager = WebSocketManager(
            prefs = prefs,
            onStatusChange = { status -> tvStatus.text = "Status: $status" },
            onCallRequest = { _, _, customerName, phoneNumber ->
                recentCallLog.add(0, "$customerName — $phoneNumber")
                tvRecentCalls.text = recentCallLog.take(10).joinToString("\n")
                openSystemDialler(phoneNumber)
            }
        )

        btnLoginPair.setOnClickListener { loginAndPair() }
        btnReconnect.setOnClickListener {
            startCallService(reconnect = true)
        }
        btnLogout.setOnClickListener {
            stopService(Intent(this, CallService::class.java))
            prefs.clearPairing()
            clearWebViewSession()
            updateUiState()
        }

        updateUiState()
        requestRequiredPermissions()
        checkForAppUpdate()
    }

    private fun requestRequiredPermissions() {
        val perms = mutableListOf(
            Manifest.permission.CALL_PHONE,
            Manifest.permission.READ_PHONE_STATE,
            Manifest.permission.ANSWER_PHONE_CALLS,
            Manifest.permission.READ_CONTACTS,
            Manifest.permission.WRITE_CONTACTS,
            Manifest.permission.READ_CALL_LOG
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
            perms.add(Manifest.permission.READ_MEDIA_AUDIO)
        } else {
            perms.add(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        val missing = perms.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, missing.toTypedArray(), 101)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "Enable 'Display over other apps' for background calling", Toast.LENGTH_LONG).show()
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 101 && prefs.deviceToken != null) {
            startCallService(reconnect = true)
        }
    }

    override fun onResume() {
        super.onResume()
        val filter = IntentFilter().apply {
            addAction(CallService.ACTION_STATUS)
            addAction(CallService.ACTION_SYNC_DONE)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(statusReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(statusReceiver, filter)
        }
        tvStatus.text = "Status: ${CallService.currentStatus}"
        val syncToken = prefs.deviceToken?.takeIf { it.isNotEmpty() } ?: prefs.jwtToken
        if (!syncToken.isNullOrEmpty()) {
            syncPhoneContactsAndCalls(prefs.serverUrl, syncToken)
        }
        checkForAppUpdate()
    }

    override fun onPause() {
        super.onPause()
        try { unregisterReceiver(statusReceiver) } catch (_: Exception) {}
    }

    private fun startCallService(reconnect: Boolean = false) {
        val serviceIntent = Intent(this, CallService::class.java).apply {
            if (reconnect) action = "RECONNECT"
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent)
        } else {
            startService(serviceIntent)
        }
    }

    private fun openWebCrm() {
        val baseUrl = if (prefs.serverUrl.startsWith("https://")) {
            "https://accountsup.com/CRM/"
        } else {
            prefs.serverUrl.replace(":8000", ":5173")
        }
        val jwt = prefs.jwtToken
        val webUrl = if (!jwt.isNullOrEmpty()) {
            "$baseUrl#sso=${Uri.encode(jwt)}"
        } else {
            baseUrl
        }
        findViewById<ScrollView>(R.id.scrollMain).visibility = View.GONE
        webViewCrm.visibility = View.VISIBLE
        webViewCrm.loadUrl(webUrl)
    }

    private fun clearWebViewSession() {
        WebStorage.getInstance().deleteAllData()
        CookieManager.getInstance().removeAllCookies(null)
        CookieManager.getInstance().flush()
        webViewCrm.clearCache(true)
        webViewCrm.loadUrl("about:blank")
    }

    private fun updateUiState() {
        if (prefs.deviceToken != null) {
            layoutLogin.visibility = View.GONE
            layoutHome.visibility = View.VISIBLE
            tvStaffInfo.text = "${prefs.staffName ?: "Advisor"} (@${prefs.username ?: ""})"
            tvStatus.text = "Status: ${CallService.currentStatus}"
            startCallService(reconnect = CallService.currentStatus == "Disconnected")
            val syncToken = prefs.deviceToken?.takeIf { it.isNotEmpty() } ?: prefs.jwtToken
            if (!syncToken.isNullOrEmpty()) {
                syncPhoneContactsAndCalls(prefs.serverUrl, syncToken)
            }
            openWebCrm()
        } else {
            webViewCrm.visibility = View.GONE
            findViewById<ScrollView>(R.id.scrollMain).visibility = View.VISIBLE
            layoutLogin.visibility = View.VISIBLE
            layoutHome.visibility = View.GONE
        }
    }

    private fun openSystemDialler(phoneNumber: String) {
        val hasCallPermission = ContextCompat.checkSelfPermission(
            this, Manifest.permission.CALL_PHONE
        ) == PackageManager.PERMISSION_GRANTED

        if (hasCallPermission) {
            val intent = Intent(Intent.ACTION_CALL).apply {
                data = Uri.fromParts("tel", phoneNumber, null)
            }
            startActivity(intent)
        } else {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.CALL_PHONE), 101)
            val intent = Intent(Intent.ACTION_DIAL).apply {
                data = Uri.fromParts("tel", phoneNumber, null)
            }
            startActivity(intent)
        }
    }

    private fun loginAndPair() {
        val server = prefs.serverUrl
        val username = etUsername.text.toString().trim()
        val password = etPassword.text.toString()

        if (username.isEmpty() || password.isEmpty()) {
            Toast.makeText(this, "Enter username and password", Toast.LENGTH_SHORT).show()
            return
        }

        val loginJson = JSONObject().apply {
            put("username", username)
            put("password", password)
        }
        val req = Request.Builder()
            .url("$server/api/auth/login")
            .post(loginJson.toString().toRequestBody("application/json".toMediaType()))
            .build()

        httpClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, "Connection failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }

            override fun onResponse(call: Call, response: Response) {
                val body = response.body?.string() ?: ""
                if (!response.isSuccessful) {
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "Login failed (${response.code})", Toast.LENGTH_SHORT).show()
                    }
                    return
                }
                val jwt = JSONObject(body).getString("access_token")
                prefs.jwtToken = jwt
                pairDevice(server, jwt)
            }
        })
    }

    private fun pairDevice(server: String, jwt: String) {
        val androidId = Settings.Secure.getString(contentResolver, Settings.Secure.ANDROID_ID) ?: "unknown-uid"
        val pairJson = JSONObject().apply {
            put("device_name", "${Build.MANUFACTURER} ${Build.MODEL}")
            put("device_model", Build.MODEL)
            put("device_uid", androidId)
        }
        val req = Request.Builder()
            .url("$server/api/devices/pair")
            .addHeader("Authorization", "Bearer $jwt")
            .post(pairJson.toString().toRequestBody("application/json".toMediaType()))
            .build()

        httpClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, "Pairing failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }

            override fun onResponse(call: Call, response: Response) {
                val body = response.body?.string() ?: ""
                if (!response.isSuccessful) {
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "Pairing error (${response.code})", Toast.LENGTH_SHORT).show()
                    }
                    return
                }
                val json = JSONObject(body)
                prefs.deviceToken = json.getString("device_token")
                prefs.staffName = json.getString("full_name")
                prefs.username = json.getString("username")

                syncPhoneContactsAndCalls(server, jwt)

                runOnUiThread {
                    clearWebViewSession()
                    Toast.makeText(this@MainActivity, "Device Paired!", Toast.LENGTH_SHORT).show()
                    updateUiState()
                }
            }
        })
    }

    private fun syncPhoneContactsAndCalls(server: String, jwt: String) {
        Thread {
            try {
                val contactsArr = JSONArray()
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
                    val seenPhones = HashSet<String>()
                    contentResolver.query(
                        ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                        arrayOf(
                            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                            ContactsContract.CommonDataKinds.Phone.NUMBER
                        ),
                        null, null, null
                    )?.use { cursor ->
                        val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                        val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
                        while (cursor.moveToNext() && contactsArr.length() < 500) {
                            val name = if (nameIdx >= 0) cursor.getString(nameIdx)?.trim() ?: "" else ""
                            val num = if (numIdx >= 0) cursor.getString(numIdx)?.trim() ?: "" else ""
                            val digits = num.replace(Regex("[^0-9]"), "")
                            val normKey = if (digits.length >= 10) digits.takeLast(10) else digits
                            if (name.isNotEmpty() && digits.length >= 7 && seenPhones.add(normKey)) {
                                contactsArr.put(JSONObject().apply {
                                    put("name", name)
                                    put("phone", num)
                                })
                            }
                        }
                    }
                }

                val callsArr = JSONArray()
                if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CALL_LOG) == PackageManager.PERMISSION_GRANTED) {
                    contentResolver.query(
                        CallLog.Calls.CONTENT_URI,
                        arrayOf(
                            CallLog.Calls.CACHED_NAME,
                            CallLog.Calls.NUMBER,
                            CallLog.Calls.TYPE,
                            CallLog.Calls.DATE,
                            CallLog.Calls.DURATION
                        ),
                        null, null, "${CallLog.Calls.DATE} DESC"
                    )?.use { cursor ->
                        val nameIdx = cursor.getColumnIndex(CallLog.Calls.CACHED_NAME)
                        val numIdx = cursor.getColumnIndex(CallLog.Calls.NUMBER)
                        val typeIdx = cursor.getColumnIndex(CallLog.Calls.TYPE)
                        val dateIdx = cursor.getColumnIndex(CallLog.Calls.DATE)
                        val durIdx = cursor.getColumnIndex(CallLog.Calls.DURATION)
                        while (cursor.moveToNext() && callsArr.length() < 50) {
                            val cName = if (nameIdx >= 0) cursor.getString(nameIdx) ?: "" else ""
                            val num = if (numIdx >= 0) cursor.getString(numIdx)?.trim() ?: "" else ""
                            val typeInt = if (typeIdx >= 0) cursor.getInt(typeIdx) else CallLog.Calls.OUTGOING_TYPE
                            val dateMs = if (dateIdx >= 0) cursor.getLong(dateIdx) else System.currentTimeMillis()
                            val durSec = if (durIdx >= 0) cursor.getInt(durIdx) else 0
                            val typeStr = when (typeInt) {
                                CallLog.Calls.INCOMING_TYPE -> "Incoming"
                                CallLog.Calls.MISSED_TYPE -> "Missed"
                                else -> "Outgoing"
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
                }

                if (contactsArr.length() == 0 && callsArr.length() == 0) return@Thread

                // 1. Send recent call logs FIRST in a fast request so Call History updates immediately
                if (callsArr.length() > 0) {
                    val callSyncBody = JSONObject().apply {
                        put("contacts", JSONArray())
                        put("call_logs", callsArr)
                    }
                    val callReq = Request.Builder()
                        .url("$server/api/leads/sync-phone")
                        .addHeader("Authorization", "Bearer $jwt")
                        .post(callSyncBody.toString().toRequestBody("application/json".toMediaType()))
                        .build()
                    httpClient.newCall(callReq).execute().use { resp ->
                        if (resp.isSuccessful) {
                            notifyWebCrmSynced()
                        }
                    }
                }

                // 2. Sync phone contacts right after in the background (never blocks call history)
                if (contactsArr.length() > 0) {
                    val contactSyncBody = JSONObject().apply {
                        put("contacts", contactsArr)
                        put("call_logs", JSONArray())
                    }
                    val contactReq = Request.Builder()
                        .url("$server/api/leads/sync-phone")
                        .addHeader("Authorization", "Bearer $jwt")
                        .post(contactSyncBody.toString().toRequestBody("application/json".toMediaType()))
                        .build()
                    httpClient.newCall(contactReq).execute().use { resp ->
                        if (resp.isSuccessful) {
                            notifyWebCrmSynced()
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }.start()
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun saveContact(name: String, phone: String): Boolean {
            if (ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.WRITE_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
                return false
            }
            return try {
                val ops = ArrayList<ContentProviderOperation>()
                ops.add(
                    ContentProviderOperation.newInsert(ContactsContract.RawContacts.CONTENT_URI)
                        .withValue(ContactsContract.RawContacts.ACCOUNT_TYPE, null)
                        .withValue(ContactsContract.RawContacts.ACCOUNT_NAME, null)
                        .build()
                )
                ops.add(
                    ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.StructuredName.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.StructuredName.DISPLAY_NAME, name)
                        .build()
                )
                ops.add(
                    ContentProviderOperation.newInsert(ContactsContract.Data.CONTENT_URI)
                        .withValueBackReference(ContactsContract.Data.RAW_CONTACT_ID, 0)
                        .withValue(ContactsContract.Data.MIMETYPE, ContactsContract.CommonDataKinds.Phone.CONTENT_ITEM_TYPE)
                        .withValue(ContactsContract.CommonDataKinds.Phone.NUMBER, phone)
                        .withValue(ContactsContract.CommonDataKinds.Phone.TYPE, ContactsContract.CommonDataKinds.Phone.TYPE_MOBILE)
                        .build()
                )
                contentResolver.applyBatch(ContactsContract.AUTHORITY, ops)
                true
            } catch (_: Exception) {
                false
            }
        }
    }

    private fun checkForAppUpdate() {
        val currentCode = try {
            val info = packageManager.getPackageInfo(packageName, 0)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode.toInt()
            else @Suppress("DEPRECATION") info.versionCode
        } catch (_: Exception) {
            1
        }
        val req = Request.Builder()
            .url("${prefs.serverUrl}/api/app/version")
            .get()
            .build()
        httpClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {}
            override fun onResponse(call: Call, response: Response) {
                val body = response.body?.string() ?: ""
                if (!response.isSuccessful) return
                try {
                    val json = JSONObject(body)
                    val remoteCode = json.optInt("version_code", currentCode)
                    val remoteName = json.optString("version_name", "latest")
                    val apkUrl = json.optString("apk_url", "")
                    val notes = json.optString("release_notes", "A newer version of MO CRM is available.")
                    if (remoteCode > currentCode && apkUrl.isNotEmpty()) {
                        runOnUiThread {
                            AlertDialog.Builder(this@MainActivity)
                                .setTitle("Update Available (v$remoteName)")
                                .setMessage(notes)
                                .setCancelable(true)
                                .setNegativeButton("Later", null)
                                .setPositiveButton("Update Now") { _, _ ->
                                    startApkUpdate(apkUrl)
                                }
                                .show()
                        }
                    }
                } catch (_: Exception) {
                }
            }
        })
    }

    private fun startApkUpdate(apkUrl: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            Toast.makeText(this, "Allow 'Install unknown apps' for MO CRM, then tap Update again", Toast.LENGTH_LONG).show()
            startActivity(
                Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:$packageName")
                )
            )
            return
        }
        Toast.makeText(this, "Downloading MO CRM update...", Toast.LENGTH_SHORT).show()
        val req = Request.Builder().url(apkUrl).get().build()
        httpClient.newCall(req).enqueue(object : Callback {
            override fun onFailure(call: Call, e: IOException) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, "Update download failed: ${e.message}", Toast.LENGTH_LONG).show()
                }
            }

            override fun onResponse(call: Call, response: Response) {
                if (!response.isSuccessful) {
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "Update unavailable (HTTP ${response.code})", Toast.LENGTH_SHORT).show()
                    }
                    response.close()
                    return
                }
                try {
                    val updatesDir = File(cacheDir, "updates").apply { mkdirs() }
                    val apkFile = File(updatesDir, "mo-crm-update.apk")
                    response.body?.byteStream()?.use { input ->
                        apkFile.outputStream().use { output -> input.copyTo(output) }
                    }
                    response.close()
                    val apkUri = FileProvider.getUriForFile(
                        this@MainActivity,
                        "${applicationContext.packageName}.fileprovider",
                        apkFile
                    )
                    runOnUiThread {
                        val installIntent = Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(apkUri, "application/vnd.android.package-archive")
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(installIntent)
                    }
                } catch (e: Exception) {
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "Install error: ${e.message}", Toast.LENGTH_LONG).show()
                    }
                }
            }
        })
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webViewCrm.isInitialized && webViewCrm.visibility == View.VISIBLE && webViewCrm.canGoBack()) {
            webViewCrm.goBack()
        } else {
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        wsManager.disconnect()
    }
}
