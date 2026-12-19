package com.amancrm.app

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

class SecurePrefs(context: Context) {
    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context,
        "aman_crm_secure_prefs",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    var serverUrl: String
        get() = (prefs.getString("server_url", "https://aman-crm-backend-production.up.railway.app") ?: "https://aman-crm-backend-production.up.railway.app").trim().trimEnd('/')
        set(value) = prefs.edit().putString("server_url", value.trim().trimEnd('/')).apply()

    var deviceToken: String?
        get() = prefs.getString("device_token", null)
        set(value) = prefs.edit().putString("device_token", value).apply()

    var staffName: String?
        get() = prefs.getString("staff_name", null)
        set(value) = prefs.edit().putString("staff_name", value).apply()

    var username: String?
        get() = prefs.getString("username", null)
        set(value) = prefs.edit().putString("username", value).apply()

    var jwtToken: String?
        get() = prefs.getString("jwt_token", null)
        set(value) = prefs.edit().putString("jwt_token", value).apply()

    fun clearPairing() {
        prefs.edit().remove("device_token").remove("jwt_token").remove("staff_name").remove("username").apply()
    }
}
