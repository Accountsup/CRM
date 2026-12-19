package com.amancrm.app

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.widget.*
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException

class MainActivity : AppCompatActivity() {

    private lateinit var prefs: SecurePrefs
    private lateinit var wsManager: WebSocketManager
    private val httpClient = OkHttpClient()

    private lateinit var layoutLogin: LinearLayout
    private lateinit var layoutHome: LinearLayout
    private lateinit var etServerUrl: EditText
    private lateinit var etUsername: EditText
    private lateinit var etPassword: EditText
    private lateinit var btnLoginPair: Button
    private lateinit var tvStatus: TextView
    private lateinit var tvStaffInfo: TextView
    private lateinit var tvRecentCalls: TextView
    private lateinit var btnReconnect: Button
    private lateinit var btnLogout: Button

    private val recentCallLog = mutableListOf<String>()

    private val statusReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val status = intent?.getStringExtra(CallService.EXTRA_STATUS) ?: return
            tvStatus.text = "Status: $status"
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        prefs = SecurePrefs(this)

        layoutLogin = findViewById(R.id.layoutLogin)
        layoutHome = findViewById(R.id.layoutHome)
        etServerUrl = findViewById(R.id.etServerUrl)
        etUsername = findViewById(R.id.etUsername)
        etPassword = findViewById(R.id.etPassword)
        btnLoginPair = findViewById(R.id.btnLoginPair)
        tvStatus = findViewById(R.id.tvStatus)
        tvStaffInfo = findViewById(R.id.tvStaffInfo)
        tvRecentCalls = findViewById(R.id.tvRecentCalls)
        btnReconnect = findViewById(R.id.btnReconnect)
        btnLogout = findViewById(R.id.btnLogout)

        etServerUrl.setText(prefs.serverUrl)

        wsManager = WebSocketManager(
            prefs = prefs,
            onStatusChange = { status -> tvStatus.text = "Status: $status" },
            onCallRequest = { _, customerName, phoneNumber ->
                recentCallLog.add(0, "$customerName — $phoneNumber")
                tvRecentCalls.text = recentCallLog.take(10).joinToString("\n")
                openSystemDialler(phoneNumber)
            }
        )

        btnLoginPair.setOnClickListener { loginAndPair() }
        btnReconnect.setOnClickListener {
            startCallService()
        }
        btnLogout.setOnClickListener {
            stopService(Intent(this, CallService::class.java))
            prefs.clearPairing()
            updateUiState()
        }

        updateUiState()
        requestRequiredPermissions()
    }

    private fun requestRequiredPermissions() {
        val perms = mutableListOf(Manifest.permission.CALL_PHONE)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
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

    override fun onResume() {
        super.onResume()
        val filter = IntentFilter(CallService.ACTION_STATUS)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(statusReceiver, filter, RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(statusReceiver, filter)
        }
        tvStatus.text = "Status: ${CallService.currentStatus}"
    }

    override fun onPause() {
        super.onPause()
        try { unregisterReceiver(statusReceiver) } catch (_: Exception) {}
    }

    private fun startCallService() {
        val serviceIntent = Intent(this, CallService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(serviceIntent)
        } else {
            startService(serviceIntent)
        }
    }

    private fun updateUiState() {
        if (prefs.deviceToken != null) {
            layoutLogin.visibility = View.GONE
            layoutHome.visibility = View.VISIBLE
            tvStaffInfo.text = "${prefs.staffName ?: "Staff"} (@${prefs.username ?: ""})"
            tvStatus.text = "Status: ${CallService.currentStatus}"
            startCallService()
        } else {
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
        val server = etServerUrl.text.toString().trim().trimEnd('/')
        val username = etUsername.text.toString().trim()
        val password = etPassword.text.toString()

        if (server.isEmpty() || username.isEmpty() || password.isEmpty()) {
            Toast.makeText(this, "Fill all fields", Toast.LENGTH_SHORT).show()
            return
        }
        prefs.serverUrl = server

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

                runOnUiThread {
                    Toast.makeText(this@MainActivity, "Device Paired!", Toast.LENGTH_SHORT).show()
                    updateUiState()
                }
            }
        })
    }

    override fun onDestroy() {
        super.onDestroy()
        wsManager.disconnect()
    }
}
