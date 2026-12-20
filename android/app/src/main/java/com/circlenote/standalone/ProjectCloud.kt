package com.circlenote.standalone

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.URLEncoder
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

internal open class ProjectFailure(message: String) : Exception(message)
internal class ProjectNotFound(message: String) : ProjectFailure(message)
internal class ProjectConflict(message: String) : ProjectFailure(message)

internal const val MAX_PROJECT = 1_000_000
internal const val MAX_API_RESPONSE = 6_000_000
internal const val PROJECT_REPO = "example/notes"
internal const val PROVIDER_GITHUB = "github"
internal const val PROVIDER_VAULT = "vault"
private const val ANNOTATIONS_DIR = ".circlenote/annotations"
private val NOTE_EXTENSIONS = setOf(".html", ".md", ".markdown", ".txt")
private val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
private val githubHttpClient by lazy {
    OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(18, TimeUnit.SECONDS)
        .writeTimeout(18, TimeUnit.SECONDS)
        .followRedirects(false)
        .followSslRedirects(false)
        .build()
}

private fun safePart(part: String) = part.isNotBlank() && part.length <= 120 && !part.startsWith(".") &&
    part.none { it in "/\\?#%" || it.isISOControl() } && part.toByteArray().size <= 210
private fun safePath(path: String) = path.length <= 600 && path.split('/').all(::safePart)
private fun encodePart(part: String) = URLEncoder.encode(part, "UTF-8").replace("+", "%20")
private fun encodePath(path: String) = path.split('/').joinToString("/") { encodePart(it) }

internal fun noteExtension(name: String): String {
    val leaf = name.substringAfterLast('/')
    val dot = leaf.lastIndexOf('.')
    return if (dot <= 0) "" else leaf.substring(dot).lowercase()
}

internal interface CloudVault {
    fun syncIndex(knownHeadSha: String? = null): ProjectIndexSnapshot
    fun read(name: String): ProjectFile
    fun create(draft: ProjectFile): ProjectFile
    fun update(draft: ProjectFile, base: String): ProjectFile
    fun delete(name: String, expectedSha: String): String
    fun readAnnotations(name: String): AnnotationSnapshot
    fun writeAnnotations(name: String, changes: JSONArray, importLegacy: Boolean = false): AnnotationSnapshot
}

internal data class ProjectSource(
    val repo: String = PROJECT_REPO,
    val branch: String = "main",
    val folder: String = "projects",
    val label: String = repo.substringAfter('/'),
    val provider: String = PROVIDER_GITHUB,
    val endpoint: String = "",
    val autoSync: Boolean = false,
) {
    init {
        require(provider == PROVIDER_GITHUB || provider == PROVIDER_VAULT)
        require(folder.isEmpty() || safePath(folder))
        require(label.isNotBlank() && label.length <= 80 && label.none { it.isISOControl() })
        if (provider == PROVIDER_GITHUB) {
            require(Regex("[A-Za-z0-9-]{1,39}/[A-Za-z0-9_.-]{1,100}").matches(repo) && !repo.substringAfter('/').startsWith("."))
            require(safePath(branch) && branch.none { it.isWhitespace() || it in "~^:*[" } && ".." !in branch)
        } else {
            normalizeVaultEndpoint(endpoint)
        }
    }
    val isVault get() = provider == PROVIDER_VAULT
    val uniqueKey get() = if (isVault) "vault:${endpoint.trimEnd('/').lowercase()}:${folder.lowercase()}" else "github:${repo.lowercase()}"
    val id get() = if (isVault) {
        blobId("vault\u0000" + endpoint.trimEnd('/').lowercase() + "\u0000" + folder)
    } else {
        blobId(repo.lowercase() + "\u0000" + branch + "\u0000" + folder)
    }
    val prefix get() = if (folder.isEmpty()) "" else "$folder/"
    val displayLocation get() = if (isVault) endpoint.removePrefix("https://") else repo
    fun json(): JSONObject = JSONObject()
        .put("repo", repo)
        .put("branch", branch)
        .put("folder", folder)
        .put("label", label)
        .put("provider", provider)
        .put("endpoint", endpoint)
        .put("autoSync", autoSync)
        .put("id", id)
    companion object {
        fun parse(obj: JSONObject): ProjectSource {
            val provider = obj.optString("provider", PROVIDER_GITHUB).ifBlank { PROVIDER_GITHUB }
            val folder = obj.optString("folder", "")
            val autoSync = obj.optBoolean("autoSync", false)
            if (provider == PROVIDER_VAULT) {
                val endpoint = normalizeVaultEndpoint(obj.getString("endpoint"))
                val defaultLabel = folder.substringAfterLast('/').ifBlank { "私有云 Vault" }
                val label = obj.optString("label", "").trim().ifBlank { defaultLabel }
                return ProjectSource(
                    repo = endpoint.removePrefix("https://"),
                    branch = "",
                    folder = folder,
                    label = label,
                    provider = PROVIDER_VAULT,
                    endpoint = endpoint,
                    autoSync = autoSync,
                )
            }
            return ProjectSource(
                repo = obj.getString("repo"),
                branch = obj.getString("branch"),
                folder = folder,
                label = obj.getString("label"),
                provider = PROVIDER_GITHUB,
                endpoint = "",
                autoSync = autoSync,
            )
        }
    }
}

internal fun validProject(name: String) = safePath(name) && noteExtension(name) in NOTE_EXTENSIONS

internal fun blobId(content: String): String {
    val bytes = content.toByteArray()
    val digest = MessageDigest.getInstance("SHA-1")
    digest.update("blob ${bytes.size}\u0000".toByteArray())
    return digest.digest(bytes).joinToString("") { "%02x".format(it) }
}

internal data class ProjectFile(val name: String, val html: String, val sha: String = blobId(html)) {
    init {
        if (!validProject(name) || html.toByteArray().size > MAX_PROJECT ||
            blobId(html) != sha) throw ProjectFailure("文件无效、过大或校验失败，已保留原版本。")
    }
}

internal data class ProjectIndexEntry(val path: String, val sha: String, val size: Long)

internal data class ProjectIndexSnapshot(
    val headSha: String?,
    val changed: Boolean,
    val entries: List<ProjectIndexEntry>,
    val annotationPaths: Set<String> = emptySet(),
)

internal data class AnnotationSnapshot(
    val sha: String?,
    val revision: Int,
    val annotations: JSONArray,
)

internal fun githubApi(source: ProjectSource, token: String, method: String, repoPath: String, body: String?): String {
    val req = Request.Builder()
        .url("https://api.github.com/repos/${source.repo}$repoPath")
        .header("Authorization", "Bearer $token")
        .header("Accept", "application/vnd.github+json")
        .header("Cache-Control", "no-cache")
        .header("User-Agent", "CircleNote-Android")
    when (method.uppercase()) {
        "GET" -> req.get()
        "PUT" -> req.put((body ?: "").toRequestBody(JSON_MEDIA))
        "DELETE" -> req.delete((body ?: "").toRequestBody(JSON_MEDIA))
        else -> throw IllegalArgumentException("Unsupported method: $method")
    }
    githubHttpClient.newCall(req.build()).execute().use { response ->
        when (val code = response.code) {
            200, 201 -> Unit
            401, 403 -> throw ProjectFailure("GitHub 未授权或已限流。请检查令牌有效期和 Contents 权限。")
            404 -> throw ProjectNotFound("找不到文件、分支或无访问权限，请检查仓库授权及路径。")
            409, 422 -> throw ProjectConflict("云端版本发生变化或拒绝写入。草稿已保留，请刷新并核对。")
            else -> throw ProjectFailure("GitHub 请求未确认（HTTP $code）。请刷新核对。")
        }
        val stream = response.body?.byteStream() ?: return ""
        val out = ByteArrayOutputStream()
        val chunk = ByteArray(8192)
        while (true) {
            val n = stream.read(chunk)
            if (n < 0) break
            if (out.size() + n > MAX_API_RESPONSE) throw ProjectFailure("云端响应超出读取上限。")
            out.write(chunk, 0, n)
        }
        return out.toString("UTF-8")
    }
}

internal fun githubRequest(source: ProjectSource, token: String, path: String, body: String?): String {
    val base = if (source.folder.isEmpty()) "" else "/" + encodePath(source.folder)
    return githubApi(source, token, if (body == null) "GET" else "PUT", "/contents$base$path", body)
}

/** GitHub-backed cloud vault supporting Markdown, HTML, TXT, incremental Git Trees sync, and sidecar annotations. */
internal class ProjectCloud(
    private val api: (method: String, repoPath: String, body: String?) -> String,
    private val encode: (ByteArray) -> String,
    private val decode: (String) -> ByteArray,
    private val source: ProjectSource = ProjectSource(),
) : CloudVault {
    constructor(
        request: (String, String?) -> String,
        encode: (ByteArray) -> String,
        decode: (String) -> ByteArray,
        source: ProjectSource = ProjectSource(),
    ) : this(
        api = { method, repoPath, body ->
            val contentsPrefix = "/contents" + if (source.folder.isEmpty()) "" else "/" + encodePath(source.folder)
            if (repoPath.startsWith(contentsPrefix) && (method == "GET" || method == "PUT")) {
                request(repoPath.removePrefix(contentsPrefix), body)
            } else {
                throw UnsupportedOperationException(repoPath)
            }
        },
        encode = encode,
        decode = decode,
        source = source,
    )

    private val contentsBase get() = "/contents" + if (source.folder.isEmpty()) "" else "/" + encodePath(source.folder)
    private val ref get() = "?ref=" + encodePart(source.branch)

    private fun contentsPath(relative: String) = "$contentsBase/$relative"
    private fun noteContentsPath(name: String): String {
        require(validProject(name))
        return contentsPath(encodePath(name))
    }
    private fun annotationRelPath(name: String): String {
        require(validProject(name))
        return "$ANNOTATIONS_DIR/$name.json"
    }
    private fun annotationContentsPath(name: String) = contentsPath(encodePath(annotationRelPath(name)))

    override fun syncIndex(knownHeadSha: String?): ProjectIndexSnapshot {
        val treeSnapshot = try {
            syncViaGitTree(knownHeadSha)
        } catch (_: UnsupportedOperationException) {
            null
        } catch (_: ProjectNotFound) {
            null
        }
        if (treeSnapshot != null) return treeSnapshot
        val entries = listViaContents()
        return ProjectIndexSnapshot(headSha = null, changed = true, entries = entries)
    }

    private fun syncViaGitTree(knownHeadSha: String?): ProjectIndexSnapshot? {
        val refObj = JSONObject(api("GET", "/git/ref/heads/${encodePath(source.branch)}", null))
        val headSha = refObj.optJSONObject("object")?.optString("sha").orEmpty()
        if (headSha.isBlank()) return null
        if (knownHeadSha != null && knownHeadSha == headSha) {
            return ProjectIndexSnapshot(headSha = headSha, changed = false, entries = emptyList())
        }
        val treeObj = JSONObject(api("GET", "/git/trees/${encodePart(headSha)}?recursive=1", null))
        if (treeObj.optBoolean("truncated", false)) return null
        val tree = treeObj.optJSONArray("tree") ?: return null
        val entries = mutableListOf<ProjectIndexEntry>()
        val annotations = mutableSetOf<String>()
        val prefix = source.prefix
        val annPrefix = "$ANNOTATIONS_DIR/"
        for (i in 0 until tree.length()) {
            val item = tree.getJSONObject(i)
            if (item.optString("type") != "blob") continue
            val fullPath = item.optString("path")
            if (prefix.isNotEmpty() && !fullPath.startsWith(prefix)) continue
            val rel = fullPath.removePrefix(prefix)
            if (rel.startsWith(annPrefix) && rel.endsWith(".json")) {
                val notePath = rel.removePrefix(annPrefix).removeSuffix(".json")
                if (validProject(notePath)) annotations.add(notePath)
                continue
            }
            val size = item.optLong("size", 0L)
            val sha = item.optString("sha")
            if (validProject(rel) && size <= MAX_PROJECT && sha.isNotBlank()) {
                entries.add(ProjectIndexEntry(rel, sha, size))
            }
        }
        return ProjectIndexSnapshot(
            headSha = headSha,
            changed = true,
            entries = entries.distinctBy { it.path }.sortedBy { it.path },
            annotationPaths = annotations,
        )
    }

    private fun listViaContents(): List<ProjectIndexEntry> {
        val result = mutableListOf<ProjectIndexEntry>()
        val pending = java.util.ArrayDeque<String>().apply { add("") }
        var visited = 0
        while (pending.isNotEmpty()) {
            if (Thread.currentThread().isInterrupted) throw InterruptedException()
            if (++visited > 48) throw ProjectFailure("子目录过多，请在设置中选择更具体的路径。")
            val dir = pending.removeFirst()
            val dirPath = if (dir.isEmpty()) contentsBase else contentsPath(encodePath(dir))
            val files = JSONArray(api("GET", dirPath + ref, null))
            if (files.length() >= 1000) throw ProjectFailure("目录条目过多，请选择更具体的路径。")
            for (i in 0 until files.length()) {
                val item = files.getJSONObject(i)
                val name = item.optString("name")
                if (!safePart(name)) continue
                val path = if (dir.isEmpty()) name else "$dir/$name"
                if (item.optString("path") != source.prefix + path || !safePath(path)) continue
                when (item.optString("type")) {
                    "dir" -> pending.add(path)
                    "file" -> {
                        val size = item.optLong("size", 0L)
                        if (validProject(path) && size <= MAX_PROJECT) {
                            result.add(ProjectIndexEntry(path, item.optString("sha"), size))
                        }
                    }
                }
            }
        }
        return result.distinctBy { it.path }.sortedBy { it.path }
    }

    fun list(): List<String> = syncIndex(null).entries.map { it.path }

    override fun read(name: String): ProjectFile {
        val data = JSONObject(api("GET", noteContentsPath(name) + ref, null))
        if (data.optString("type") != "file" || data.optString("path") != source.prefix + name ||
            data.optString("encoding") != "base64" || data.optInt("size") > MAX_PROJECT)
            throw ProjectFailure("只支持 1 MB 以内的 Markdown、HTML 或文本文件。")
        return ProjectFile(name, String(decode(data.getString("content")), Charsets.UTF_8), data.getString("sha"))
    }

    override fun create(draft: ProjectFile): ProjectFile {
        val body = JSONObject()
            .put("branch", source.branch)
            .put("message", "CircleNote 新建 " + draft.name)
            .put("content", encode(draft.html.toByteArray()))
        val receipt = try {
            JSONObject(api("PUT", noteContentsPath(draft.name), body.toString()))
        } catch (_: ProjectConflict) {
            throw ProjectConflict("云端已存在同名文件，请换一个名称或刷新目录。")
        }
        if (receipt.getJSONObject("content").getString("sha") != draft.sha ||
            receipt.getJSONObject("commit").optString("sha").isBlank())
            throw ProjectFailure("新建回执不匹配，请刷新核对云端。")
        val saved = read(draft.name)
        if (saved != draft) throw ProjectFailure("新建后云端内容已变化，请刷新核对。")
        return saved
    }

    override fun update(draft: ProjectFile, base: String): ProjectFile {
        val current = read(draft.name)
        if (current.html == draft.html) return current // Previous PUT may have timed out.
        if (current.sha != base) throw ProjectConflict("云端有更新，未覆盖。草稿已保留，请刷新并对照新版。")
        val body = JSONObject().put("sha", base).put("branch", source.branch)
            .put("message", "CircleNote 更新 " + draft.name)
            .put("content", encode(draft.html.toByteArray()))
        val receipt = JSONObject(api("PUT", noteContentsPath(draft.name), body.toString()))
        if (receipt.getJSONObject("content").getString("sha") != draft.sha ||
            receipt.getJSONObject("commit").optString("sha").isBlank())
            throw ProjectFailure("提交回执不匹配，请刷新核对云端。")
        val saved = read(draft.name)
        if (saved != draft) throw ProjectFailure("提交后云端内容已变化，请刷新核对。")
        return saved
    }

    override fun delete(name: String, expectedSha: String): String {
        val current = read(name)
        if (current.sha != expectedSha) throw ProjectConflict("云端内容已变化，未删除。请刷新后再确认。")
        val body = JSONObject()
            .put("sha", expectedSha)
            .put("branch", source.branch)
            .put("message", "CircleNote 删除 $name")
        val receipt = JSONObject(api("DELETE", noteContentsPath(name), body.toString()))
        val commit = receipt.optJSONObject("commit")?.optString("sha").orEmpty()
        if (commit.isBlank()) throw ProjectFailure("删除回执异常，请刷新核对云端。")
        runCatching { deleteAnnotationSidecar(name) }
        return commit
    }

    private fun deleteAnnotationSidecar(name: String) {
        val current = readAnnotations(name)
        val sha = current.sha ?: return
        val body = JSONObject()
            .put("sha", sha)
            .put("branch", source.branch)
            .put("message", "CircleNote 清理批注 $name")
        api("DELETE", annotationContentsPath(name), body.toString())
    }

    override fun readAnnotations(name: String): AnnotationSnapshot {
        val raw = try {
            api("GET", annotationContentsPath(name) + ref, null)
        } catch (_: ProjectNotFound) {
            return AnnotationSnapshot(sha = null, revision = 0, annotations = JSONArray())
        }
        val data = JSONObject(raw)
        if (data.optString("type") != "file" || data.optString("encoding") != "base64" ||
            data.optInt("size") > MAX_PROJECT)
            throw ProjectFailure("云端批注文件格式无效或过大。")
        val text = String(decode(data.getString("content")), Charsets.UTF_8)
        val sha = data.getString("sha")
        val parsed = runCatching { JSONObject(text) }.getOrNull()
        val list = parsed?.optJSONArray("annotations")
            ?: runCatching { JSONArray(text) }.getOrNull()
            ?: JSONArray()
        val rev = parsed?.optInt("revision", 1) ?: 1
        return AnnotationSnapshot(sha = sha, revision = rev, annotations = list)
    }

    override fun writeAnnotations(name: String, changes: JSONArray, importLegacy: Boolean): AnnotationSnapshot {
        for (attempt in 0..1) {
            val current = readAnnotations(name)
            val merged = mergeAnnotationList(current.annotations, changes, importLegacy)
            if (canonicalArray(merged) == canonicalArray(current.annotations)) {
                return current
            }
            val nextRev = current.revision + 1
            try {
                if (merged.length() == 0) {
                    val sha = current.sha ?: return AnnotationSnapshot(null, current.revision, merged)
                    val body = JSONObject()
                        .put("sha", sha)
                        .put("branch", source.branch)
                        .put("message", "CircleNote 清理批注 $name")
                    api("DELETE", annotationContentsPath(name), body.toString())
                    return AnnotationSnapshot(null, nextRev, merged)
                }
                val payload = JSONObject()
                    .put("version", 1)
                    .put("revision", nextRev)
                    .put("note", name)
                    .put("annotations", merged)
                    .toString(2) + "\n"
                val body = JSONObject()
                    .put("branch", source.branch)
                    .put("message", "CircleNote 同步批注 $name")
                    .put("content", encode(payload.toByteArray()))
                if (current.sha != null) body.put("sha", current.sha)
                val receipt = JSONObject(api("PUT", annotationContentsPath(name), body.toString()))
                val newSha = receipt.optJSONObject("content")?.optString("sha")?.takeIf { it.isNotBlank() }
                    ?: blobId(payload)
                return AnnotationSnapshot(newSha, nextRev, merged)
            } catch (conflict: ProjectConflict) {
                if (attempt == 1) throw conflict
            }
        }
        throw ProjectConflict("批注同步冲突，请重试。")
    }

    private fun mergeAnnotationList(existing: JSONArray, changes: JSONArray, importLegacy: Boolean): JSONArray {
        val map = LinkedHashMap<String, JSONObject>()
        for (i in 0 until existing.length()) {
            val item = existing.optJSONObject(i) ?: continue
            val id = item.optString("id")
            if (id.isNotBlank()) map[id] = item
        }
        for (i in 0 until changes.length()) {
            val change = changes.optJSONObject(i) ?: continue
            val id = change.optString("id")
            if (id.isBlank()) continue
            val value = change.optJSONObject("value")
            if (importLegacy) {
                if (value != null && !map.containsKey(id)) map[id] = value
            } else if (value != null) {
                map[id] = value
            } else {
                map.remove(id)
            }
        }
        val out = JSONArray()
        for (item in map.values) out.put(item)
        return out
    }

    private fun canonicalArray(array: JSONArray): String {
        val items = mutableListOf<String>()
        for (i in 0 until array.length()) items.add(canonicalValue(array.get(i)))
        return items.joinToString(",", "[", "]")
    }

    private fun canonicalValue(value: Any?): String = when (value) {
        null, JSONObject.NULL -> "null"
        is JSONObject -> value.keys().asSequence().toList().sorted()
            .joinToString(",", "{", "}") { k -> JSONObject.quote(k) + ":" + canonicalValue(value.get(k)) }
        is JSONArray -> canonicalArray(value)
        is String -> JSONObject.quote(value)
        else -> value.toString()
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
