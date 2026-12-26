package com.circlenote.standalone

import org.json.JSONObject

object HermesConfig {
    val providers = mapOf(
        "stepfun" to Pair("https://api.stepfun.com/v1", "step-5-preview"),
        "kimicode" to Pair("https://api.kimi.com/coding/v1", "kimi-for-coding"),
        "deepseek" to Pair("https://api.deepseek.com", "deepseek-flash"),
        "openrouter" to Pair("https://openrouter.ai/api/v1", "stepfun/step-3.5-flash")
    )
    fun normalize(input: JSONObject, previous: JSONObject?): JSONObject {
        val provider = input.optString("provider", "stepfun")
        val preset = providers[provider] ?: throw IllegalArgumentException("不支持的模型服务")
        val model = input.optString("model", preset.second).trim()
        require(model.length in 1..200 && Regex("[A-Za-z0-9._/:+-]+").matches(model)) { "模型标识无效" }
        val supplied = input.optString("apiKey").trim()
        val key = supplied.ifEmpty { if (previous?.optString("provider") == provider) previous?.optString("apiKey") ?: "" else "" }
        require(key.isEmpty() || key.length in 8..4096 && key.none { it.isWhitespace() || it.code < 32 }) { "API Key 格式无效" }
        return JSONObject().put("provider", provider).put("base", preset.first).put("model", model).put("apiKey", key).put("modelExplicit", true)
    }
    fun defaults(provider: String = "stepfun"): JSONObject = normalize(JSONObject().put("provider", provider), null)
    fun metadata(config: JSONObject): JSONObject = JSONObject().put("provider", config.getString("provider"))
        .put("base", config.getString("base")).put("model", config.getString("model"))
        .put("keyConfigured", config.optString("apiKey").isNotEmpty())
        .put("keySource", if (config.optString("apiKey").isNotEmpty()) "custom" else "none")
    fun validateBody(body: JSONObject): JSONObject {
        require(body.toString().length <= 1500000) { "笔记上下文过大，请缩短后重试" }
        require(body.optString("provider") == "hermes") { "新包当前仅内置 Hermes；Codex 尚未集成" }
        require(body.optString("content").length in 0..120000) { "当前笔记上下文无效" }
        require((body.optJSONArray("messages")?.length() ?: 0) in 1..36) { "对话上下文无效" }
        return body
    }
}
