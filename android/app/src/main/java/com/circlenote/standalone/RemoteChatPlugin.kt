package com.circlenote.standalone

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(name = "RemoteChat")
class RemoteChatPlugin : Plugin() {
    private class Stream { val stopped = AtomicBoolean(false); @Volatile var connection: HttpURLConnection? = null }
    private val streams = ConcurrentHashMap<String, Stream>()
    private val worker = Executors.newFixedThreadPool(2)
    private val timer = Executors.newSingleThreadScheduledExecutor()
    @Synchronized @PluginMethod fun start(call: PluginCall) {
        val id = call.getString("streamId") ?: ""; val jobId = call.getString("jobId") ?: ""
        val endpoint: String
        try { require(Regex("[a-f0-9]{32}").matches(id)) { "回复流标识无效" }; endpoint = RemoteChatProtocol.endpoint(call.getString("base") ?: "", jobId) }
        catch (e: Exception) { call.reject(e.message ?: "AI 服务地址无效"); return }
        if (streams.size >= 2 || streams.containsKey(id)) { call.reject("已有两个回复连接，请先停止一个"); return }
        val stream = Stream(); streams[id] = stream
        worker.execute {
            var conn: HttpURLConnection? = null
            var timeout: java.util.concurrent.ScheduledFuture<*>? = null
            try {
                if (stream.stopped.get()) return@execute
                conn = URL(endpoint).openConnection() as HttpURLConnection; stream.connection = conn
                conn.instanceFollowRedirects = false; conn.requestMethod = "GET"; conn.connectTimeout = 10000; conn.readTimeout = 25000
                conn.setRequestProperty("Accept", "text/event-stream"); conn.setRequestProperty("Cache-Control", "no-store")
                timeout = timer.schedule({ conn.disconnect() }, 195, TimeUnit.SECONDS)
                if (stream.stopped.get()) return@execute
                val status = conn.responseCode
                require(status == 200) { if (status == 404) "AI 请求已不存在，Mac 服务可能重启，请重试" else "AI 回复连接失败（HTTP $status）" }
                require(conn.contentType?.startsWith("text/event-stream") == true) { "服务未返回 AI 回复流，请检查网关地址" }
                conn.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                    RemoteChatProtocol.consume(reader, jobId) { snapshot ->
                        if (stream.stopped.get()) throw InterruptedException()
                        notifyListeners("snapshot", JSObject().put("streamId", id).put("snapshot", JSObject(snapshot.toString())))
                    }
                }
            } catch (e: Exception) {
                if (!stream.stopped.get()) notifyListeners("snapshot", JSObject().put("streamId", id).put("error", if (e is IllegalArgumentException) e.message else "AI 连接中断或超时，已收到的回复保留，可重试"))
            } finally { timeout?.cancel(false); conn?.disconnect(); streams.remove(id, stream) }
        }
        call.resolve()
    }
    @PluginMethod fun stopStream(call: PluginCall) {
        streams.remove(call.getString("streamId") ?: "")?.let { it.stopped.set(true); it.connection?.disconnect() }
        call.resolve()
    }
    override fun handleOnDestroy() {
        for (stream in streams.values) { stream.stopped.set(true); stream.connection?.disconnect() }; streams.clear()
        worker.shutdownNow(); timer.shutdownNow(); super.handleOnDestroy()
    }
}
