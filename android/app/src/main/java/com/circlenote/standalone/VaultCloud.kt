package com.circlenote.standalone

import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

private val VAULT_JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
private val vaultHttpClient by lazy {
    OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(18, TimeUnit.SECONDS)
        .writeTimeout(18, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()
}

private fun encodeQuery(value: String) = URLEncoder.encode(value, "UTF-8").replace("+", "%20")

internal fun normalizeVaultEndpoint(raw: String): String {
    val trimmed = raw.trim().trimEnd('/')
    val url = trimmed.toHttpUrlOrNull() ?: throw IllegalArgumentException("请填写有效的 HTTPS 私有云地址。")
    require(url.isHttps) { "私有云 Vault 仅支持 HTTPS 连接。" }
    require(url.username.isEmpty() && url.password.isEmpty() && url.query == null && url.fragment == null) {
        "私有云地址不应包含用户名、查询参数或锚点。"
    }
    return trimmed
}

internal fun vaultApi(endpoint: String, token: String, method: String, route: String, body: String?): String {
    val base = normalizeVaultEndpoint(endpoint)
    val req = Request.Builder()
        .url("$base/v1/${route.trimStart('/')}")
        .header("Authorization", "Bearer $token")
        .header("Accept", "application/json")
        .header("Cache-Control", "no-cache")
        .header("User-Agent", "CircleNote-Android")
    when (method.uppercase()) {
        "GET" -> req.get()
        "POST" -> req.post((body ?: "{}").toRequestBody(VAULT_JSON_MEDIA))
        "PUT" -> req.put((body ?: "{}").toRequestBody(VAULT_JSON_MEDIA))
        "DELETE" -> req.delete((body ?: "{}").toRequestBody(VAULT_JSON_MEDIA))
        else -> throw IllegalArgumentException("Unsupported method: $method")
    }
    vaultHttpClient.newCall(req.build()).execute().use { response ->
        val raw = response.body?.byteStream()?.use { stream ->
            val out = ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            while (true) {
                val n = stream.read(chunk)
                if (n < 0) break
                if (out.size() + n > MAX_API_RESPONSE) throw ProjectFailure("云端响应超出读取上限。")
                out.write(chunk, 0, n)
            }
            out.toString("UTF-8")
        }.orEmpty()
        val msg = runCatching { JSONObject(raw).optString("message") }.getOrNull().orEmpty()
        when (val code = response.code) {
            200, 201 -> return raw
            401, 403 -> throw ProjectFailure(msg.ifBlank { "私有云令牌无权执行此操作，请检查权限或更换令牌。" })
            404 -> throw ProjectNotFound(msg.ifBlank { "私有云未找到目标或令牌无效，请检查地址与令牌。" })
            409, 422 -> throw ProjectConflict(msg.ifBlank { "云端版本发生变化或文件冲突。草稿已保留，请刷新核对。" })
            413 -> throw ProjectFailure(msg.ifBlank { "文件超过 1 MB 上限，未写入。" })
            429 -> throw ProjectFailure("请求过于频繁，请稍后重试。")
            else -> throw ProjectFailure(msg.ifBlank { "私有云请求未确认（HTTP $code）。请刷新核对。" })
        }
    }
}

/** Client for self-hosted CircleNote Private Vault (e.g. Aliyun), sharing the CloudVault contract with GitHub. */
internal class VaultCloud(
    private val api: (method: String, route: String, body: String?) -> String,
    private val source: ProjectSource,
) : CloudVault {
    private fun fullPath(name: String): String {
        require(validProject(name))
        return source.prefix + name
    }

    override fun syncIndex(knownHeadSha: String?): ProjectIndexSnapshot {
        val params = mutableListOf<String>()
        if (source.folder.isNotEmpty()) params.add("folder=" + encodeQuery(source.folder))
        if (!knownHeadSha.isNullOrBlank()) params.add("knownHead=" + encodeQuery(knownHeadSha))
        val query = if (params.isEmpty()) "" else "?" + params.joinToString("&")
        val obj = JSONObject(api("GET", "index$query", null))
        val headSha = obj.optString("headSha").takeIf { it.isNotBlank() }
        val changed = obj.optBoolean("changed", true)
        if (!changed) {
            return ProjectIndexSnapshot(headSha = headSha, changed = false, entries = emptyList())
        }
        val filesArr = obj.optJSONArray("files") ?: JSONArray()
        val entries = mutableListOf<ProjectIndexEntry>()
        for (i in 0 until filesArr.length()) {
            val item = filesArr.getJSONObject(i)
            val path = item.optString("path")
            val sha = item.optString("sha")
            val size = item.optLong("size", 0L)
            if (validProject(path) && sha.isNotBlank() && size <= MAX_PROJECT) {
                entries.add(ProjectIndexEntry(path, sha, size))
            }
        }
        val annArr = obj.optJSONArray("annotationPaths") ?: JSONArray()
        val annSet = mutableSetOf<String>()
        for (i in 0 until annArr.length()) {
            val path = annArr.optString(i)
            if (validProject(path)) annSet.add(path)
        }
        return ProjectIndexSnapshot(
            headSha = headSha,
            changed = true,
            entries = entries.distinctBy { it.path }.sortedBy { it.path },
            annotationPaths = annSet,
        )
    }

    override fun read(name: String): ProjectFile {
        val path = fullPath(name)
        val obj = JSONObject(api("GET", "file?path=" + encodeQuery(path), null))
        if (obj.optString("path") != path) throw ProjectFailure("云端返回路径不匹配。")
        return ProjectFile(name, obj.getString("content"), obj.getString("sha"))
    }

    override fun create(draft: ProjectFile): ProjectFile {
        val path = fullPath(draft.name)
        val body = JSONObject().put("path", path).put("content", draft.html).toString()
        val receipt = JSONObject(api("PUT", "file", body))
        if (receipt.optString("sha") != draft.sha) throw ProjectFailure("新建回执校验不匹配，请刷新核对。")
        val saved = read(draft.name)
        if (saved != draft) throw ProjectFailure("新建后云端内容已变化，请刷新核对。")
        return saved
    }

    override fun update(draft: ProjectFile, base: String): ProjectFile {
        val path = fullPath(draft.name)
        val body = JSONObject()
            .put("path", path)
            .put("content", draft.html)
            .put("expectedSha", base)
            .toString()
        val receipt = JSONObject(api("PUT", "file", body))
        if (receipt.optString("sha") != draft.sha) throw ProjectFailure("提交回执校验不匹配，请刷新核对。")
        val saved = read(draft.name)
        if (saved != draft) throw ProjectFailure("提交后云端内容已变化，请刷新核对。")
        return saved
    }

    override fun delete(name: String, expectedSha: String): String {
        val path = fullPath(name)
        val body = JSONObject().put("path", path).put("expectedSha", expectedSha).toString()
        val receipt = JSONObject(api("DELETE", "file", body))
        val commit = receipt.optString("commit")
        if (!receipt.optBoolean("deleted", false) || commit.isBlank()) {
            throw ProjectFailure("删除回执异常，请刷新核对云端。")
        }
        return commit
    }

    override fun readAnnotations(name: String): AnnotationSnapshot {
        val path = fullPath(name)
        val obj = JSONObject(api("GET", "annotations?path=" + encodeQuery(path), null))
        return AnnotationSnapshot(
            sha = obj.optString("sha").takeIf { it.isNotBlank() && it != "null" },
            revision = obj.optInt("revision", 0),
            annotations = obj.optJSONArray("annotations") ?: JSONArray(),
        )
    }

    override fun writeAnnotations(name: String, changes: JSONArray, importLegacy: Boolean): AnnotationSnapshot {
        val path = fullPath(name)
        val body = JSONObject()
            .put("path", path)
            .put("changes", changes)
            .put("importLegacy", importLegacy)
            .toString()
        val obj = JSONObject(api("POST", "annotations", body))
        return AnnotationSnapshot(
            sha = obj.optString("sha").takeIf { it.isNotBlank() && it != "null" },
            revision = obj.optInt("revision", 0),
            annotations = obj.optJSONArray("annotations") ?: JSONArray(),
        )
    }
}
