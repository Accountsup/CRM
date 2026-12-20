package com.amancrm.app

import android.os.Handler
import android.os.Looper
import okhttp3.*
import org.json.JSONObject
import java.util.concurrent.TimeUnit

class WebSocketManager(
    private val prefs: SecurePrefs,
    private val onStatusChange: (String) -> Unit,
    private val onCallRequest: (requestId: String, callRequestId: Int, customerName: String, phoneNumber: String) -> Unit,
    private val onEndCall: ((requestId: String) -> Unit)? = null,
    private val onFollowupReminder: ((customerName: String, phoneNumber: String, date: String, time: String, remarks: String) -> Unit)? = null,
    private val onWhatsAppSend: ((phoneNumber: String, message: String) -> Unit)? = null
) {
    private val client = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .build()

    private var webSocket: WebSocket? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val handledRequestIds = HashSet<String>()
    private var shouldReconnect = false

    fun connect() {
        val token = prefs.deviceToken ?: return
        shouldReconnect = true
        val wsBase = prefs.serverUrl
            .replace("https://", "wss://")
            .replace("http://", "ws://")
        val url = "$wsBase/ws/device?token=$token"

        onStatusChange("Reconnecting...")
        val request = Request.Builder().url(url).build()
        val socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                if (ws !== webSocket) return
                mainHandler.post { onStatusChange("Connected") }
            }

            override fun onMessage(ws: WebSocket, text: String) {
                if (ws !== webSocket) return
                try {
                    val json = JSONObject(text)
                    val event = json.optString("event")
                    if (event == "CALL_REQUEST") {
                        val reqId = json.optString("request_id")
                        val callReqId = json.optInt("call_request_id", -1)
                        val name = json.optString("customer_name")
                        val phone = json.optString("phone_number")

                        // Deduplicate WebSocket messages
                        if (reqId.isNotEmpty() && !handledRequestIds.contains(reqId)) {
                            handledRequestIds.add(reqId)
                            ws.send(JSONObject().apply {
                                put("event", "CALL_ACK")
                                put("request_id", reqId)
                            }.toString())

                            mainHandler.post {
                                onCallRequest(reqId, callReqId, name, phone)
                                ws.send(JSONObject().apply {
                                    put("event", "DIALLER_OPENED")
                                    put("request_id", reqId)
                                }.toString())
                            }
                        }
                    } else if (event == "END_CALL") {
                        val reqId = json.optString("request_id")
                        mainHandler.post { onEndCall?.invoke(reqId) }
                    } else if (event == "FOLLOWUP_REMINDER") {
                        val name = json.optString("customer_name")
                        val phone = json.optString("phone_number")
                        val date = json.optString("followup_date")
                        val time = json.optString("followup_time")
                        val remarks = json.optString("remarks")
                        mainHandler.post { onFollowupReminder?.invoke(name, phone, date, time, remarks) }
                    } else if (event == "WHATSAPP_SEND") {
                        val phone = json.optString("phone_number")
                        val message = json.optString("message")
                        mainHandler.post { onWhatsAppSend?.invoke(phone, message) }
                    }
                } catch (_: Exception) {
                }
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                if (ws !== webSocket) return
                mainHandler.post { onStatusChange("Disconnected") }
                scheduleReconnect()
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (ws !== webSocket) return
                mainHandler.post { onStatusChange("Disconnected") }
                if (code != 4001) scheduleReconnect()
            }
        })
        webSocket = socket
    }

    private fun scheduleReconnect() {
        if (!shouldReconnect) return
        mainHandler.postDelayed({
            if (shouldReconnect && prefs.deviceToken != null) {
                connect()
            }
        }, 4000)
    }

    fun sendEvent(event: String, requestId: String) {
        if (requestId.isEmpty()) return
        webSocket?.send(JSONObject().apply {
            put("event", event)
            put("request_id", requestId)
        }.toString())
    }

    fun disconnect() {
        shouldReconnect = false
        webSocket?.close(1000, "User disconnected")
        webSocket = null
        onStatusChange("Disconnected")
    }
}
