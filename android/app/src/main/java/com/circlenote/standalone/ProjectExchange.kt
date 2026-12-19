package com.circlenote.standalone

import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import java.util.zip.GZIPInputStream
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup

/** One grant, one folder, one in-memory proposal. No remote approval or deletion operation. */
internal class ProjectExchange(
    root: File,
    private val appId: String,
    private val atomic: (File, ByteArray) -> Unit,
    private val valid: () -> Boolean
) {
    companion object {
        const val FOLDER = "项目总览"
        private const val LIMIT = 1_000_000
        private val ID = Regex("[0-9a-f]{32}")
        private val HASH = Regex("[0-9a-f]{64}")
        private fun digest(bytes: ByteArray) = bytes.toByteString().sha256().hex()
        private fun allowed(name: String) = name.matches(Regex("""[\p{L}\p{N}][\p{L}\p{N} ._()（）·+&×-]{0,95}\.html""")) &&
            name.toByteArray().size <= 220
    }

    private val root = File(root.parentFile!!.canonicalFile,root.name)
    private val dir = File(this.root, FOLDER)
    private val history = NoteHistory(File(this.root, ".circlenote-history"), atomic)
    private val session = UUID.randomUUID().toString().replace("-", "")
    private val receipts = mutableMapOf<String, JSONObject>()
    private var transfer: Transfer? = null
    @Volatile var pending: Proposal? = null
        private set

    private class Transfer(val id: String, val name: String, val base: String, val sha: String, val size: Int) {
        val packed = ByteArrayOutputStream()
    }
    data class Proposal(val id: String, val name: String, val base: String, val sha: String,
                        val html: String, val preview: String, val before: String)
    private class Snapshot(val source: String, val current: String, val version: String?) {
        val bytes = current.toByteArray()
        val sha = digest(bytes)
        val revision = digest((version.orEmpty() + "/" + digest(source.toByteArray()) + "/" + sha).toByteArray())
    }
    private fun target(name: String): File {
        require(allowed(name) && root.isDirectory && root.canonicalFile == root.absoluteFile)
        val file = File(dir, name)
        require(file.canonicalFile == file.absoluteFile)
        return file
    }
    private fun snapshot(name: String): Snapshot? {
        val file = target(name)
        if (!file.exists()) return null
        require(file.isFile && file.length() in 1L..LIMIT.toLong())
        val path = "$FOLDER/$name"
        val source = file.readText()
        val version = history.list(path).currentId
        val current = version?.let {
            val d = history.read(path, it)
            require(d.version.format == ".html")
            d.content
        } ?: source
        return Snapshot(source, current, version).also { require(it.bytes.size <= LIMIT) }
    }
    private fun checkBase(name: String, base: String): Snapshot? {
        val state = snapshot(name)
        if ((state?.revision ?: "new") != base) throw Conflict()
        return state
    }
    private class Conflict : Exception()
    private fun fail(reason: String) = JSONObject().put("error",reason)
    private fun receipt(id: String, status: String): JSONObject =
        JSONObject().put("id",id).put("status",status).also { receipts[id] = it }

    fun run(req: JSONObject): JSONObject = synchronized(NotebookFiles.lock) {
        try {
            require(valid() && req.length() == 2)
            val tool = req.getString("tool")
            val args = req.getJSONObject("args")
            fun fields(vararg names: String) {
                require(args.keys().asSequence().toSet() == names.toSet())
            }
            fun id() = args.getString("id").also { require(ID.matches(it)) }
            when (tool) {
                "project_info" -> {
                    fields()
                    JSONObject().put("scope","projects").put("app",appId).put("session",session)
                        .put("folder",FOLDER).put("approval","phone").put("maxBytes",LIMIT)
                }
                "project_list" -> {
                    fields("offset")
                    require(dir.canonicalFile == dir.absoluteFile)
                    val names = dir.listFiles().orEmpty().filter {
                        allowed(it.name) && it.isFile && it.canonicalFile == it.absoluteFile
                    }.map { it.name }.sorted()
                    val offset = args.getInt("offset")
                    require(offset in 0..names.size)
                    val end = minOf(offset + 64,names.size)
                    JSONObject().put("files", JSONArray(names.subList(offset,end))).also {
                        if (end < names.size) it.put("nextOffset",end)
                    }
                }
                "project_read" -> {
                    fields("name","offset","revision")
                    val s = snapshot(args.getString("name")) ?: return@synchronized fail("not_found")
                    val offset = args.getInt("offset")
                    val expected = args.getString("revision")
                    if ((offset != 0 || expected.isNotEmpty()) && s.revision != expected) throw Conflict()
                    require(offset in 0 until s.bytes.size)
                    val end = minOf(offset + 48000, s.bytes.size)
                    JSONObject().put("revision",s.revision).put("sha256",s.sha).put("bytes",s.bytes.size)
                        .put("data",s.bytes.copyOfRange(offset,end).toByteString().base64())
                }
                "project_begin" -> {
                    fields("id","name","base","sha256","bytes")
                    if (pending != null || transfer != null) return@synchronized fail("busy")
                    val t = Transfer(id(),args.getString("name"),args.getString("base"),
                        args.getString("sha256"),args.getInt("bytes"))
                    require(t.id !in receipts && t.size in 1..LIMIT && HASH.matches(t.sha))
                    require(t.base == "new" || HASH.matches(t.base))
                    val original = checkBase(t.name,t.base)
                    if (original?.sha == t.sha) return@synchronized fail("unchanged")
                    transfer = t
                    receipt(t.id,"receiving")
                }
                "project_chunk" -> {
                    fields("id","offset","data")
                    val t = requireNotNull(transfer)
                    require(t.id == id() && args.getInt("offset") == t.packed.size())
                    val part = requireNotNull(args.getString("data").decodeBase64()).toByteArray()
                    require(part.size in 1..1800 && t.packed.size() + part.size <= LIMIT + 4096)
                    t.packed.write(part)
                    JSONObject().put("offset",t.packed.size())
                }
                "project_review" -> {
                    fields("id")
                    val t = requireNotNull(transfer)
                    require(t.id == id())
                    transfer = null
                    receipt(t.id,"invalid")
                    val bytes = GZIPInputStream(t.packed.toByteArray().inputStream()).bounded(t.size)
                    require(bytes.size == t.size && digest(bytes) == t.sha)
                    val html = String(bytes, Charsets.UTF_8)
                    require(html.toByteArray().contentEquals(bytes) && !html.contains('\u0000'))
                    val doc = Jsoup.parse(html)
                    doc.select("script,style,iframe,object,embed,template,svg").remove()
                    val text = doc.body().wholeText().trim()
                    require(text.isNotBlank() && Regex("<(html|body|main|article|h1|section|p|table)(\\s|>)",
                        RegexOption.IGNORE_CASE).containsMatchIn(html))
                    val old = checkBase(t.name,t.base)
                    pending = Proposal(t.id,t.name,t.base,t.sha,html,text,old?.current.orEmpty())
                    receipt(t.id,"pending")
                }
                "project_status" -> {
                    fields("id")
                    receipts[id()] ?: fail("unknown_proposal")
                }
                "project_cancel" -> {
                    fields("id")
                    val key = id()
                    if (transfer?.id == key) transfer = null
                    else if (pending?.id == key) pending = null
                    else return@synchronized fail("not_pending")
                    receipt(key,"cancelled")
                }
                else -> fail("forbidden")
            }
        } catch (_: Conflict) { fail("version_changed") }
          catch (_: Exception) { fail("invalid_or_unavailable") }
    }

    /** Only the native confirmation dialog has a reference to this method. */
    fun decide(shown: Proposal, accept: Boolean): String = synchronized(NotebookFiles.lock) {
        if (pending !== shown || !valid()) return@synchronized "expired"
        pending = null
        val id = shown.id
        if (!accept) {
            receipt(id,"rejected")
            return@synchronized "rejected"
        }
        try {
            val previous = checkBase(shown.name,shown.base)
            val file = target(shown.name)
            val path = "$FOLDER/" + shown.name
            check(valid())
            if (previous == null) {
                check(history.list(path).currentId == null)
                NotebookFiles(root).create(path,shown.html)
            } else {
                history.save(path,id,previous.version,previous.version,shown.html,".html","Mac Agent · 项目更新",
                    """{"kind":"agent-project"}""",previous.source,".html",previous.current,
                    { value -> atomic(file,value.toByteArray()) })
            }
            val saved = requireNotNull(snapshot(shown.name))
            require(saved.sha == shown.sha && saved.source == shown.html)
            receipt(id,"saved").put("sha256",saved.sha).put("revision",saved.revision).put("name",shown.name)
            "saved"
        } catch (_: Conflict) {
            receipt(id,"version_changed")
            "version_changed"
        } catch (_: Exception) {
            receipt(id,"verify_required")
            "verify_required"
        }
    }
}
