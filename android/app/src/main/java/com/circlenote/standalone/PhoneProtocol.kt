package com.circlenote.standalone

import java.io.File
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup

/** One in-memory grant. The relay receives the channel id but never the code or the keys. */
internal class PhoneProtocol(val code: String = generate(), private val maxPacket: Int = 3072) {
    companion object {
        private val rng = SecureRandom()
        private const val alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
        private fun generate() = (1..26).map { alphabet[rng.nextInt(32)] }.joinToString("")
    }
    private fun derive(role: String) = ("circlenote-v1/" + role + "/" + code)
        .toByteArray().toByteString().sha256()
    val channel = derive("channel").hex()
    private val seen = HashSet<String>()
    private fun cipher(id: String, role: String, iv: ByteArray, mode: Int) =
        Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(mode, SecretKeySpec(derive(role).toByteArray(), "AES"), GCMParameterSpec(128, iv))
            updateAAD(id.toByteArray())
        }
    fun receive(packet: JSONObject): Pair<String, JSONObject> {
        val id = packet.getString("id")
        require(id.matches(Regex("[a-f0-9]{32}")) && id !in seen && seen.size < 600)
        val raw = requireNotNull(packet.getString("box").decodeBase64()).toByteArray()
        require(raw.size in 29..maxPacket)
        val plain = cipher(id, "request", raw.copyOf(12), Cipher.DECRYPT_MODE)
            .doFinal(raw, 12, raw.size - 12)
        seen.add(id)
        return id to JSONObject(String(plain, Charsets.UTF_8))
    }
    fun reply(id: String, result: JSONObject): String {
        val iv = ByteArray(12).also { rng.nextBytes(it) }
        val encrypted = cipher(id, "response", iv, Cipher.ENCRYPT_MODE).doFinal(result.toString().toByteArray())
        val box = (iv + encrypted).toByteString().base64()
        require(box.length <= 196608)
        return JSONObject().put("id", id).put("box", box).toString()
    }
}

internal class PhoneNote(private val base: File, val book: String, val path: String) {
    private val root = File(base.canonicalFile, book)
    val file = File(root, path)
    fun validate() {
        require(book.matches(Regex("[A-Za-z0-9_-]{1,100}")) && root.canonicalFile == root.absoluteFile)
        require(file.canonicalFile == file.absoluteFile && file.canonicalPath.startsWith(root.canonicalPath + "/"))
        require(path.length in 1..1023 && path.none { it.code < 32 || it == '\\' })
        require(path.split('/').none { it.isBlank() || it.startsWith('.') })
        require(file.isFile && file.extension.lowercase() in setOf("html","md","markdown","txt"))
    }
    // Caller never provides a path. Consult the same ledger the reader uses, including rollbacks.
    fun current(): PhoneText = synchronized(NotebookFiles.lock) {
        validate()
        val historyRoot = File(root, ".circlenote-history")
        val history = NoteHistory(historyRoot, { _, _ -> error("read only") })
        val bookDir = File(historyRoot, path.toByteArray().toByteString().sha256().hex())
        val version = if (bookDir.isDirectory) history.list(path).currentId else null
        if (version != null) {
            val d = history.read(path, version)
            PhoneText(file.name, d.content, d.version.format, d.version.created)
        } else {
            require(file.length() <= 8L * 1024 * 1024)
            PhoneText(file.name, file.readText(), "." + file.extension.lowercase(), file.lastModified())
        }
    }
}

internal class PhoneText(val title: String, source: String, format: String, val modified: Long) {
    private val text = if (format == ".html") {
        val doc = Jsoup.parse(source)
        doc.select("script,style,noscript,template,svg,iframe,object,[hidden]").remove()
        doc.body().select("p,li,div,tr,h1,h2,h3,h4,h5,h6").after("<br>")
        doc.body().wholeText().ifBlank { doc.body().text() }
    } else source.replace(Regex("!\\[[^\\]\\n]*]\\(data:image/[^)\\n]+\\)", RegexOption.IGNORE_CASE), "[图片]")
    private val version = text.toByteArray().toByteString().sha256().hex()
    private val task = Regex("""^\s*(?:[-*+]\s+)?(\[ ]|\[x]|TODO\b|DONE\b|待办|已完成)[：:\s]*(.+)$""", RegexOption.IGNORE_CASE)
    private fun boundary(n: Int) = if (n in 1 until text.length && text[n].isLowSurrogate()) n - 1 else n
    fun run(request: JSONObject): JSONObject {
        val tool = request.getString("tool")
        val args = request.getJSONObject("args")
        require(request.length() == 2)
        val out = JSONObject().put("version", version).put("updated", modified)
        when (tool) {
            "read_note" -> {
                require(args.keys().asSequence().all { it in setOf("offset", "version") })
                val offset = if (args.has("offset")) args.get("offset") as Int else 0
                require(offset in 0..text.length && boundary(offset) == offset)
                val expected = if (args.has("version")) args.get("version") as String else ""
                if ((offset > 0 || expected.isNotEmpty()) && expected != version)
                    return JSONObject().put("error", "version_changed")
                val end = boundary(minOf(text.length, offset + 16000))
                out.put("title", title).put("text", text.substring(offset, end))
                if (end < text.length) out.put("nextOffset", end)
            }
            "search_note" -> {
                val query = args.get("query") as String
                require(args.length() == 1 && query.isNotBlank() && query.length <= 128)
                val snippets = JSONArray()
                var pos = 0
                var count = 0
                while (pos < text.length) {
                    val match = text.indexOf(query, pos, true)
                    if (match < 0) break
                    if (count++ < 8) snippets.put(text.substring(boundary(maxOf(0, match - 32)),
                        boundary(minOf(text.length, match + query.length + 32))))
                    pos = match + query.length
                }
                out.put("matches", count).put("snippets", snippets)
            }
            "note_stats", "list_tasks" -> {
                require(args.length() == 0)
                val tasks = JSONArray()
                var open = 0
                var done = 0
                var lines = 0
                for (row in text.lineSequence()) {
                    lines++
                    val match = task.matchEntire(row) ?: continue
                    val checked = match.groupValues[1].lowercase() in listOf("[x]", "done", "已完成")
                    if (checked) done++ else open++
                    if (tool == "list_tasks" && tasks.length() < 60) {
                        val label = match.groupValues[2].trim()
                        tasks.put(JSONObject().put("text", label.take(320).trimEnd { it.isHighSurrogate() })
                            .put("done", checked).put("truncated", label.length > 320))
                    }
                }
                out.put("open", open).put("done", done)
                if (tool == "list_tasks") out.put("items", tasks).put("truncated", open + done > 60)
                else out.put("lines", lines).put("characters", text.codePointCount(0, text.length))
            }
            else -> error("forbidden")
        }
        return out
    }
}
