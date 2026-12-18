package com.circlenote.standalone

import java.net.URI
import java.io.Reader
import org.json.JSONObject

/** A narrow, validated SSE endpoint; never an arbitrary URL proxy. */
object RemoteChatProtocol {
    fun endpoint(base: String, jobId: String): String {
        require(Regex("[a-f0-9]{32}").matches(jobId)) { "AI 请求标识无效" }
        val uri = try { URI(base) } catch (_: Exception) { throw IllegalArgumentException("AI 服务地址无效") }
        require(uri.scheme in listOf("https", "http") && !uri.host.isNullOrEmpty() && uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null && uri.rawPath in listOf("", "/")) { "AI 服务地址必须是主机和端口" }
        require(uri.port == -1 || uri.port in 1..65535) { "AI 服务端口无效" }
        require(uri.host.lowercase() !in listOf("localhost", "127.0.0.1", "[::1]", "0.0.0.0")) { "请填写手机可访问的 Mac Mini 地址" }
        require(uri.scheme == "https") { "这个 HTTP 主机未被允许，请使用 HTTPS" }
        return base.trimEnd('/') + "/api/circlenote/chat/" + jobId + "/events"
    }
    fun snapshot(raw: String, jobId: String): JSONObject {
        val data = JSONObject(raw)
        require(data.optString("id") == jobId && data.optString("state") in listOf("running", "completed", "error", "cancelled") && data.opt("text") is String && data.getString("text").length <= 60000 && (!data.has("error") || data.opt("error") is String)) { "AI 回复流格式无效" }
        return data
    }
    /** Bounded lines/events, CRLF and multiline data; EOF without terminal is an interruption. */
    fun consume(reader: Reader, jobId: String, emit: (JSONObject) -> Unit) {
        val line = StringBuilder(); val event = StringBuilder()
        fun dispatch(): Boolean {
            if (event.isEmpty()) return false
            val data = snapshot(event.toString().trimEnd('\n'), jobId); event.setLength(0)
            emit(data); return data.getString("state") != "running"
        }
        while (true) {
            val c = reader.read()
            if (c < 0) throw IllegalArgumentException("回复连接中断，已收到内容保留，可重试")
            if (c == 10) {
                val value = line.toString().trimEnd('\r'); line.setLength(0)
                if (value.isEmpty()) { if (dispatch()) return }
                else if (value.startsWith("data:")) {
                    val data = value.substring(5).removePrefix(" ")
                    require(event.length + data.length <= 400000) { "AI 回复流过大" }
                    event.append(data).append('\n')
                }
            } else { require(line.length < 400000) { "AI 回复行过大" }; line.append(c.toChar()) }
        }
    }
}
