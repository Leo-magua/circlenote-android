package com.circlenote.standalone

import org.json.JSONArray
import org.json.JSONObject
import java.io.Reader
import java.util.UUID

/** Provider-specific wire protocol. Kept free of Android APIs for JVM tests. */
object CloudProtocol {
    val providers = listOf("stepfun", "volcengine")
    fun defaults(provider: String): JSONObject {
        require(provider in providers) { "请选择 StepFun 或火山" }
        return JSONObject().put("provider", provider).put("region", "cn")
            .put("model", if (provider == "stepfun") "stepaudio-3-asr-max" else "bigmodel")
            .put("resourceId", "volc.bigasr.auc_turbo").put("authMode", "apiKey")
            .put("appId", "").put("apiKey", "").put("accessKey", "").put("hotwords", "")
    }
    fun normalize(input: JSONObject, previous: JSONObject?): JSONObject {
        val cfg = defaults(input.optString("provider")); val old = previous ?: JSONObject(cfg.toString())
        for ((field, limit) in mapOf("region" to 10, "model" to 200, "authMode" to 20, "appId" to 200, "hotwords" to 1000)) {
            val value = if (input.has(field)) input.get(field) else cfg.get(field)
            require(value is String && value.length <= limit) { "配置格式或长度无效" }
            cfg.put(field, value.trim())
        }
        require(cfg.getString("region") in listOf("cn", "global") && cfg.getString("authMode") in listOf("apiKey", "appAccess")) { "区域或凭证方式无效" }
        require(cfg.getString("model").matches(Regex("[a-zA-Z0-9_.:/-]{1,200}"))) { "模型 ID 无效" }
        require(cfg.getString("appId").matches(Regex("[a-zA-Z0-9_-]*"))) { "App ID 无效" }
        require(cfg.getString("hotwords").lines().count { it.isNotBlank() } <= 100) { "术语最多 100 行" }
        for (field in listOf("apiKey", "accessKey")) {
            val value = input.opt(field) ?: ""
            require(value is String && value.length <= 4096 && value.all { it.code in 32..126 }) { "凭证格式无效" }
            cfg.put(field, value.trim().ifEmpty { old.optString(field) })
        }
        if (cfg.getString("provider") == "stepfun" && cfg.getString("region") != old.optString("region") && input.optString("apiKey").isBlank()) cfg.put("apiKey", "")
        return upgrade(cfg)
    }
    fun upgrade(cfg: JSONObject): JSONObject {
        val result = JSONObject(cfg.toString())
        if (result.optString("provider") == "stepfun" && result.optString("model") == "step-asr") result.put("model", "stepaudio-3-asr-max")
        return result
    }
    fun endpoint(cfg: JSONObject): String = if (cfg.getString("provider") == "stepfun") {
        if (cfg.getString("region") == "global") "https://api.stepfun.ai/v1/audio/asr/sse" else "https://api.stepfun.com/v1/audio/asr/sse"
    } else "https://openspeech.bytedance.com/api/v3/auc/bigmodel/recognize/flash"

    fun metadata(cfg: JSONObject): JSONObject {
        val result = upgrade(cfg)
        result.remove("apiKey"); result.remove("accessKey")
        return result.put("keyConfigured", cfg.optString("apiKey").isNotEmpty())
            .put("accessConfigured", cfg.optString("accessKey").isNotEmpty()).put("endpoint", endpoint(cfg))
    }
    fun headers(cfg: JSONObject): Map<String, String> {
        val result = mutableMapOf("Content-Type" to "application/json")
        if (cfg.getString("provider") == "stepfun") {
            require(cfg.optString("apiKey").isNotEmpty()) { "请先填写 StepFun API Key" }
            result["Authorization"] = "Bearer " + cfg.getString("apiKey")
            result["Accept"] = "text/event-stream"
        } else {
            if (cfg.getString("authMode") == "apiKey") {
                require(cfg.optString("apiKey").isNotEmpty()) { "请先填写火山语音 API Key" }
                result["X-Api-Key"] = cfg.getString("apiKey")
            } else {
                require(cfg.optString("appId").isNotEmpty() && cfg.optString("accessKey").isNotEmpty()) { "请填写火山 App ID 和 Access Token" }
                result["X-Api-App-Key"] = cfg.getString("appId"); result["X-Api-Access-Key"] = cfg.getString("accessKey")
            }
            result["X-Api-Resource-Id"] = "volc.bigasr.auc_turbo"
            result["X-Api-Request-Id"] = UUID.randomUUID().toString(); result["X-Api-Sequence"] = "-1"
        }
        return result
    }
    fun body(cfg: JSONObject, audioBase64: String): JSONObject {
        val words = cfg.getString("hotwords").lines().map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        if (cfg.getString("provider") == "stepfun") {
            val tx = JSONObject().put("model", upgrade(cfg).getString("model")).put("language", "zh").put("enable_itn", true)
            if (words.isNotEmpty()) tx.put("hotwords", JSONArray(words))
            val format = JSONObject().put("type", "wav").put("rate", 16000).put("bits", 16).put("channel", 1)
            return JSONObject().put("audio", JSONObject().put("data", audioBase64)
                .put("input", JSONObject().put("transcription", tx).put("format", format)))
        }
        val request = JSONObject().put("model_name", "bigmodel").put("enable_itn", true).put("enable_punc", true).put("enable_ddc", false)
        if (words.isNotEmpty()) request.put("corpus", JSONObject().put("context", JSONObject().put("hotwords", JSONArray(words.map { JSONObject().put("word", it) })).toString()))
        return JSONObject().put("user", JSONObject().put("uid", "circlenote-voice-lab"))
            .put("audio", JSONObject().put("data", audioBase64).put("format", "wav").put("rate", 16000).put("bits", 16).put("channel", 1)).put("request", request)
    }
    private fun text(value: String): String {
        require(value.isNotBlank() && value.length <= 12000) { "云端没有返回可用文字，本地结果已保留" }
        return value.trim()
    }
    fun parseStep(reader: Reader): String {
        val input = reader.buffered(); val line = StringBuilder(); val pending = mutableListOf<String>(); var total = 0
        fun consume(): String? {
            val payload = pending.joinToString("\n"); pending.clear()
            if (payload.isBlank() || payload == "[DONE]") return null
            val event = try { JSONObject(payload) } catch (_: Exception) { throw IllegalArgumentException("StepFun 返回格式无效") }
            require(event.optString("type") != "error") { "StepFun 识别失败，请检查凭证、模型和额度" }
            return if (event.optString("type") == "transcript.text.done") text(event.optString("text")) else null
        }
        fun acceptLine(): String? {
            val value = line.toString().trimEnd('\r'); line.setLength(0)
            return if (value.isEmpty()) consume() else { if (value.startsWith("data:")) pending.add(value.substring(5).trimStart()); null }
        }
        while (true) {
            val c = input.read(); if (c == -1) break
            total++; require(total <= 1_000_000 && line.length <= 65536) { "云端响应过大" }
            if (c == 10) acceptLine()?.let { return it } else line.append(c.toChar())
        }
        if (line.isNotEmpty()) acceptLine()?.let { return it }
        return consume() ?: throw IllegalArgumentException("StepFun 未返回完成事件，未采用中途结果")
    }
    fun parseVolc(code: String?, body: String): String {
        require(code == "20000000") { if (code == "20000003") "火山未检测到有效语音" else "火山识别失败，请检查凭证、语音资源开通状态和额度" }
        val parsed = try { JSONObject(body) } catch (_: Exception) { throw IllegalArgumentException("火山返回格式无效") }
        return text(parsed.optJSONObject("result")?.optString("text") ?: "")
    }
}
