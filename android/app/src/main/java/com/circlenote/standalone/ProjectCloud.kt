package com.circlenote.standalone

import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

internal class ProjectFailure(message: String) : Exception(message)
internal const val MAX_PROJECT = 1_000_000
internal const val PROJECT_REPO = "example/notes"
private fun safePart(part: String) = part.isNotBlank() && part.length <= 120 && !part.startsWith(".") &&
    part.none { it in "/\\?#%" || it.isISOControl() } && part.toByteArray().size <= 210
private fun safePath(path: String) = path.length <= 600 && path.split('/').all(::safePart)
private fun encodePart(part: String) = URLEncoder.encode(part, "UTF-8").replace("+", "%20")
private fun encodePath(path: String) = path.split('/').joinToString("/") { encodePart(it) }

internal data class ProjectSource(
    val repo: String = PROJECT_REPO, val branch: String = "main", val folder: String = "projects",
    val label: String = repo.substringAfter('/')
) {
    init {
        require(Regex("[A-Za-z0-9-]{1,39}/[A-Za-z0-9_.-]{1,100}").matches(repo) && !repo.substringAfter('/').startsWith("."))
        require(safePath(branch) && branch.none { it.isWhitespace() || it in "~^:*[" } && ".." !in branch)
        require(folder.isEmpty() || safePath(folder))
        require(label.isNotBlank() && label.length <= 80 && label.none { it.isISOControl() })
    }
    val id get() = blobId(repo.lowercase() + "\u0000" + branch + "\u0000" + folder)
    val prefix get() = if (folder.isEmpty()) "" else "$folder/"
    fun json() = JSONObject().put("repo", repo).put("branch", branch).put("folder", folder).put("label", label).put("id", id)
    companion object {
        fun parse(obj: JSONObject) = ProjectSource(obj.getString("repo"), obj.getString("branch"), obj.getString("folder"), obj.getString("label"))
    }
}
internal fun validProject(name: String) = safePath(name) && name.substringAfterLast('/').endsWith(".html", true)

internal fun blobId(html: String): String {
    val bytes = html.toByteArray()
    val digest = MessageDigest.getInstance("SHA-1")
    digest.update("blob ${bytes.size}\u0000".toByteArray())
    return digest.digest(bytes).joinToString("") { "%02x".format(it) }
}

internal data class ProjectFile(val name: String, val html: String, val sha: String = blobId(html)) {
    init {
        if (!validProject(name) || html.isBlank() || html.toByteArray().size > MAX_PROJECT ||
            blobId(html) != sha) throw ProjectFailure("项目文件无效、过大或校验失败，已保留原版本。")
    }
}

internal fun githubRequest(source: ProjectSource, token: String, path: String, body: String?): String {
    val base = if (source.folder.isEmpty()) "" else "/" + encodePath(source.folder)
    val conn = URL("https://api.github.com/repos/${source.repo}/contents$base$path")
        .openConnection() as HttpURLConnection
    try {
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.connectTimeout = 10000
        conn.readTimeout = 18000
        conn.setRequestProperty("Authorization", "Bearer $token")
        conn.setRequestProperty("Accept", "application/vnd.github+json")
        conn.setRequestProperty("Cache-Control", "no-cache")
        conn.setRequestProperty("User-Agent", "CircleNote-Android")
        if (body != null) {
            conn.requestMethod = "PUT"
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8")
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toByteArray()) }
        }
        when (val code = conn.responseCode) {
            200, 201 -> Unit
            401, 403 -> throw ProjectFailure("GitHub 未授权或已限流。请检查令牌有效期和 Contents 权限。")
            404 -> throw ProjectFailure("找不到项目或无访问权限，请检查仓库授权及文件名。")
            409, 422 -> throw ProjectFailure("云端版本发生变化或拒绝写入。草稿已保留，请刷新并核对。")
            else -> throw ProjectFailure("GitHub 请求未确认（HTTP $code）。请刷新核对。")
        }
        return conn.inputStream.use { input ->
            val out = ByteArrayOutputStream()
            val chunk = ByteArray(8192)
            while (true) {
                val n = input.read(chunk)
                if (n < 0) break
                if (out.size() + n > 3_200_000) throw ProjectFailure("云端响应超出读取上限。")
                out.write(chunk, 0, n)
            }
            out.toString("UTF-8")
        }
    } finally { conn.disconnect() }
}

/** Only update existing HTML files under this source. Never retry with an unreviewed SHA. */
internal class ProjectCloud(
    private val request: (String, String?) -> String,
    private val encode: (ByteArray) -> String,
    private val decode: (String) -> ByteArray,
    private val source: ProjectSource = ProjectSource(),
) {
    private fun path(name: String): String {
        require(validProject(name))
        return "/" + encodePath(name)
    }
    private val ref get() = "?ref=" + encodePart(source.branch)
    fun list(): List<String> {
        val result = mutableListOf<String>()
        val pending = java.util.ArrayDeque<String>().apply { add("") }
        var visited = 0
        while (pending.isNotEmpty()) {
            if (Thread.currentThread().isInterrupted) throw InterruptedException()
            if (++visited > 48) throw ProjectFailure("子目录过多，请在设置中选择更具体的项目路径。")
            val dir = pending.removeFirst()
            val files = JSONArray(request((if (dir.isEmpty()) "" else "/" + encodePath(dir)) + ref, null))
            if (files.length() >= 1000) throw ProjectFailure("目录条目过多，请选择更具体的项目路径。")
            for (i in 0 until files.length()) {
                val item = files.getJSONObject(i)
                val name = item.optString("name")
                if (!safePart(name)) continue
                val path = if (dir.isEmpty()) name else "$dir/$name"
                if (item.optString("path") != source.prefix + path || !safePath(path)) continue
                when (item.optString("type")) {
                    "dir" -> pending.add(path)
                    "file" -> if (validProject(path) && item.optLong("size",0L) <= MAX_PROJECT) result.add(path)
                }
            }
        }
        return result.distinct().sorted()
    }
    fun read(name: String): ProjectFile {
        val data = JSONObject(request(path(name) + ref, null))
        if (data.optString("type") != "file" || data.optString("path") != source.prefix + name ||
            data.optString("encoding") != "base64" || data.optInt("size") > MAX_PROJECT)
            throw ProjectFailure("只支持 1 MB 以内的独立 HTML 文件。")
        return ProjectFile(name, String(decode(data.getString("content")), Charsets.UTF_8), data.getString("sha"))
    }
    fun update(draft: ProjectFile, base: String): ProjectFile {
        val current = read(draft.name)
        if (current.html == draft.html) return current // Previous PUT may have timed out.
        if (current.sha != base) throw ProjectFailure("云端有更新，未覆盖。草稿已保留，请刷新并对照新版。")
        val body = JSONObject().put("sha", base).put("branch", source.branch)
            .put("message", "CircleNote 更新 " + draft.name)
            .put("content", encode(draft.html.toByteArray()))
        val receipt = JSONObject(request(path(draft.name), body.toString()))
        if (receipt.getJSONObject("content").getString("sha") != draft.sha ||
            receipt.getJSONObject("commit").optString("sha").isBlank())
            throw ProjectFailure("提交回执不匹配，请刷新核对云端。")
        val saved = read(draft.name)
        if (saved != draft) throw ProjectFailure("提交后云端内容已变化，请刷新核对。")
        return saved
    }
}

internal object ProjectText {
    private val source = Regex("""<script id="source" type="application/json">([\s\S]*?)</script>""")
    fun markdown(html: String): String? = runCatching {
        JSONObject(source.find(html)!!.groupValues[1]).getString("md")
    }.getOrNull()
    fun withMarkdown(html: String, md: String): String {
        val group = source.find(html)?.groups?.get(1) ?: throw ProjectFailure("未找到项目正文。")
        val data = JSONObject(group.value).put("md", md)
        return html.replaceRange(group.range, data.toString().replace("<", "\\u003c"))
    }
}
