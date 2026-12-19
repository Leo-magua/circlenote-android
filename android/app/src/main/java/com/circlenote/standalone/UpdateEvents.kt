package com.circlenote.standalone

import android.os.Handler
import android.os.Looper
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

/** Foreground-only invalidations. No commands, URLs, or document access on this socket. */
internal class UpdateEvents(private val url: String, private val invalidate: () -> Unit) : WebSocketListener() {
    private val main = Handler(Looper.getMainLooper())
    private var socket: WebSocket? = null
    private var running = false
    private var retry = 2000L
    private var fingerprint = ""

    fun start() {
        if (running || !url.startsWith("https://")) return
        running = true
        connect()
    }
    fun stop() {
        running = false
        main.removeCallbacksAndMessages(null)
        socket?.cancel()
        socket = null
    }
    private fun connect() {
        if (!running || socket != null) return
        val request = runCatching { Request.Builder().url(url).build() }.getOrNull() ?: return
        socket = client.newWebSocket(request, this)
    }
    override fun onMessage(webSocket: WebSocket, text: String) {
        if (!text.matches(Regex("[0-9a-f]{64}"))) return
        main.post {
            if (socket == webSocket && running) {
                retry = 2000L
                if (fingerprint != text) {
                    fingerprint = text
                    invalidate()
                }
            }
        }
    }
    private fun reconnect(ws: WebSocket) {
        main.post {
            if (socket == ws && running) {
                socket = null
                main.postDelayed({ connect() }, retry)
                retry = minOf(60000L, retry * 2)
            }
        }
    }
    override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = reconnect(webSocket)
    override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
        webSocket.close(1000, null)
        reconnect(webSocket)
    }
    companion object {
        private val client = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
            .pingInterval(30, TimeUnit.SECONDS).build()
    }
}
