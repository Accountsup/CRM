package com.amancrm.app

import android.os.Handler
import android.os.Looper
import okhttp3.*
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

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

    @Volatile
    private var webSocket: WebSocket? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val handledRequestIds = HashSet<String>()
    @Volatile
    private var shouldReconnect = false
    private val connectionGen = AtomicLong(0)

    fun connect() {
        val token = prefs.deviceToken ?: return
        shouldReconnect = true
        val gen = connectionGen.incrementAndGet()
        mainHandler.removeCallbacksAndMessages(null)
        val oldSocket = webSocket
        webSocket = null
        oldSocket?.close(1000, "Replaced by new connection")

        val wsBase = prefs.serverUrl
            .replace("https://", "wss://")
            .replace("http://", "ws://")
        val url = "$wsBase/ws/device?token=$token"

        onStatusChange("Reconnecting...")
        val request = Request.Builder().url(url).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                if (connectionGen.get() != gen) {
                    ws.close(1000, "Stale connection")
                    return
                }
                mainHandler.post { onStatusChange("Connected") }
                schedulePing(ws, gen)
            }

            override fun onMessage(ws: WebSocket, text: String) {
                if (connectionGen.get() != gen) return
                try {
                    val json = JSONObject(text)
                    val event = json.optString("event")
                    if (event == "CALL_REQUEST") {
                        val reqId = json.optString("request_id")
                        val callReqId = json.optInt("call_request_id", -1)
                        val name = json.optString("customer_name")
                        val phone = json.optString("phone_number")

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
                if (connectionGen.get() != gen) return
                mainHandler.post { onStatusChange("Disconnected") }
                scheduleReconnect(gen)
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                if (connectionGen.get() != gen) return
                mainHandler.post { onStatusChange("Disconnected") }
                if (code != 4001) scheduleReconnect(gen)
            }
        })
    }

    private fun schedulePing(ws: WebSocket, gen: Long) {
        mainHandler.postDelayed({
            if (shouldReconnect && connectionGen.get() == gen && webSocket === ws) {
                try {
                    ws.send(JSONObject().apply { put("event", "PING") }.toString())
                    schedulePing(ws, gen)
                } catch (_: Exception) {
                }
            }
        }, 25_000)
    }

    private fun scheduleReconnect(gen: Long) {
        if (!shouldReconnect || connectionGen.get() != gen) return
        mainHandler.postDelayed({
            if (shouldReconnect && connectionGen.get() == gen && prefs.deviceToken != null) {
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
        connectionGen.incrementAndGet()
        webSocket?.close(1000, "User disconnected")
        webSocket = null
        onStatusChange("Disconnected")
    }
}
