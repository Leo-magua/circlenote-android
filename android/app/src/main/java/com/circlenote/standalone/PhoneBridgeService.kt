package com.circlenote.standalone

import android.app.*
import android.content.Context
import android.content.Intent
import android.os.*
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import okhttp3.*
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.Semaphore

/** Opened by native confirmation only. No boot receiver, saved code, or automatic session restore. */
class PhoneBridgeService : Service() {
    internal class Grant(val note: PhoneNote?, val until: Long, val url: HttpUrl) {
        var projects: ProjectExchange? = null
        val crypto = PhoneProtocol()
        var status = "正在连接中转服务"
        var online = false
        var calls = 0
        var last = ""
        @Volatile var revoked = false
        fun valid() = !revoked && until > SystemClock.elapsedRealtime()
    }

    companion object {
        private const val STOP = "stop-phone-bridge"
        private const val CHANNEL = "phone-bridge"
        private const val NOTICE = 18271
        private val main by lazy { Handler(Looper.getMainLooper()) }
        private val client by lazy {
            OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(0, TimeUnit.MILLISECONDS)
                .followRedirects(false).followSslRedirects(false).pingInterval(20, TimeUnit.SECONDS).build()
        }
        @Volatile internal var current: Grant? = null
            private set
        private var service: PhoneBridgeService? = null
        internal var reason = ""
            private set

        internal fun start(context: Context, note: PhoneNote?, minutes: Int, url: HttpUrl) {
            require(current == null && minutes in listOf(15, 60) && url.isHttps)
            note?.validate()
            val grant = Grant(note, SystemClock.elapsedRealtime() + minutes * 60000L, url)
            if (note == null) {
                val root = File(context.filesDir, "notebooks/CircleNote")
                check(root.isDirectory)
                grant.projects = ProjectExchange(root, context.packageName, { file, data ->
                    file.parentFile!!.mkdirs()
                    val atomic = android.util.AtomicFile(file)
                    val output = atomic.startWrite()
                    try { output.write(data); atomic.finishWrite(output) }
                    catch (e: Exception) { atomic.failWrite(output); throw e }
                }, { current === grant && grant.valid() })
            }
            current = grant
            reason = ""
            try {
                ContextCompat.startForegroundService(context, Intent(context, PhoneBridgeService::class.java))
            } catch (_: RuntimeException) {
                stop(grant, "无法启动服务，请回到前台再试。")
            }
        }
        internal fun deleted(file: File) {
            val grant = current ?: return
            if (grant.note?.file == file) {
                grant.revoked = true
                main.post { stop(grant, "笔记已删除，原授权已撤销。") }
            }
        }
        internal fun stop(grant: Grant, message: String = "已断开，原连接码已失效。") {
            if (grant !== current) return
            grant.revoked = true
            current = null
            reason = message
            service?.let { it.disconnect(); it.stopForeground(STOP_FOREGROUND_REMOVE); it.stopSelf() }
        }
    }

    private var bound: Grant? = null
    private var socket: WebSocket? = null
    private var attempt = 0
    private val worker = Executors.newSingleThreadExecutor()
    private val available = Semaphore(3)
    private val expire = Runnable { bound?.let { stop(it, "授权时间已到，连接已关闭。") } }
    private val reconnect = Runnable { connect() }
    private fun valid(g: Grant) = current === g && g.valid() && bound === g
    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val g = current
        if (intent?.action == STOP && g != null) stop(g)
        if (g == null || !g.valid()) {
            g?.let { stop(it) }
            stopSelf(startId)
            return START_NOT_STICKY
        }
        if (bound === g) return START_NOT_STICKY
        service = this
        bound = g
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                getSystemService(NotificationManager::class.java).createNotificationChannel(
                    NotificationChannel(CHANNEL, "Mac Agent 连接", NotificationManager.IMPORTANCE_LOW))
            }
            val cancel = PendingIntent.getService(this, NOTICE,
                Intent(this, javaClass).setAction(STOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val open = PendingIntent.getActivity(this, NOTICE, Intent(this, MainActivity::class.java),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val notice = NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_sys_upload)
                .setContentTitle(if (g.projects == null) "CircleNote · 单篇笔记已授权" else "CircleNote · 项目总览")
                .setContentText(if (g.projects == null) "只读连接运行中，点击「断开」可立即撤销。" else "可读取项目，写入需在设置中逐次确认。")
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setOngoing(true)
                .setContentIntent(open).addAction(android.R.drawable.ic_menu_close_clear_cancel, "断开", cancel)
                .build()
            startForeground(NOTICE, notice)
            main.postDelayed(expire, g.until - SystemClock.elapsedRealtime())
            connect()
        } catch (_: RuntimeException) {
            stop(g, "系统限制了前台服务，请稍后再试。")
        }
        return START_NOT_STICKY
    }
    private fun disconnect() {
        main.removeCallbacks(expire)
        main.removeCallbacks(reconnect)
        socket?.cancel()
        socket = null
        bound = null
    }
    override fun onDestroy() {
        if (service === this) {
            service = null
            bound?.let { stop(it, "服务已停止。") }
        }
        disconnect()
        worker.shutdownNow()
        super.onDestroy()
    }
    override fun onTimeout(startId: Int, fgsType: Int) {
        bound?.let { stop(it, "系统已结束后台连接。") }
        stopSelf()
    }
    private fun connect() {
        val g = bound ?: return
        if (!valid(g)) return stop(g, "授权已结束。")
        val req = Request.Builder().url(g.url)
            .header("Authorization", "Bearer " + g.crypto.channel).build()
        socket = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                main.post {
                    if (socket !== ws || !valid(g)) { ws.cancel(); return@post }
                    g.online = true
                    g.status = "已连接，等待 Mac 调用"
                    attempt = 0
                }
            }
            override fun onMessage(ws: WebSocket, text: String) {
                if (text.length > 5000) { ws.cancel(); return }
                main.post {
                    if (!valid(g) || ws !== socket || !available.tryAcquire()) return@post
                    worker.execute {
                        try { handle(g, ws, text) } finally { available.release() }
                    }
                }
            }
            override fun onClosing(ws: WebSocket, code: Int, reason: String) { ws.close(1000, null) }
            override fun onClosed(ws: WebSocket, code: Int, reason: String) = retry(ws)
            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) = retry(ws)
            private fun retry(ws: WebSocket) {
                main.post {
                    if (socket !== ws || !valid(g)) return@post
                    socket = null
                    g.online = false
                    val delay = minOf(30, 1 shl minOf(5, attempt++))
                    g.status = "中转未连接，" + delay + " 秒后重试"
                    main.postDelayed(reconnect, delay * 1000L)
                }
            }
        })
    }
    private fun handle(g: Grant, ws: WebSocket, text: String) {
        try {
            val (id, request) = g.crypto.receive(JSONObject(text))
            if (!g.valid()) return
            val name = request.optString("tool")
            val label = when (name) {
                "read_note" -> "读取正文"
                "note_stats" -> "统计笔记"
                "search_note" -> "搜索正文"
                "list_tasks" -> "提取待办"
                "project_review" -> "提交项目预览"
                "project_read" -> "读取项目"
                "project_chunk" -> "接收项目"
                "project_info", "project_status", "project_list", "project_begin", "project_cancel" -> "项目连接"
                else -> "拒绝未知工具"
            }
            val result = g.projects?.run(request) ?: run {
                val note = try { requireNotNull(g.note).current() } catch (_: Exception) {
                    main.post { stop(g, "笔记不可用，已撤销授权。") }
                    return
                }
                try { note.run(request) } catch (_: Exception) {
                    JSONObject().put("error", "forbidden")
                }
            }
            val response = g.crypto.reply(id, result)
            main.post {
                if (valid(g) && socket === ws && ws.send(response)) {
                    g.calls++
                    g.last = label
                    if (g.calls >= 600) stop(g, "已达到本次调用上限。")
                }
            }
        } catch (_: Exception) {
            // Ignore unauthenticated, malformed and replayed packets. Never echo input.
        }
    }
}
