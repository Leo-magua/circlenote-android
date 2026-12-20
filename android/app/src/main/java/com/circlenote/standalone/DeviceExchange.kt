package com.circlenote.standalone

import java.io.ByteArrayOutputStream
import java.io.File
import java.util.UUID
import okio.ByteString.Companion.toByteString
import okio.ByteString.Companion.decodeBase64
import org.json.JSONObject
import org.json.JSONArray

/** A grant contains exact app-private directory names including the notebook ID. Never walk a caller's path. */
internal object DeviceFolders {
    const val PROJECTS = "CircleNote/项目总览"
    fun safe(s: String) = s.isNotBlank() && !s.startsWith('.') && s.none {
        it == '/' || it == '\\' || it.isISOControl() || it in '\u202a'..'\u202e' || it in '\u2066'..'\u2069'
    }
    fun folder(base: File, key: String): File {
        require(key.length in 1..900 && key.split('/').all(::safe))
        require(key.substringBefore('/').matches(Regex("CircleNote|import_[a-f0-9]{8}")))
        val dir = File(base.canonicalFile, key)
        require(dir.canonicalFile == dir.absoluteFile)
        require(dir.isDirectory || key == PROJECTS && !dir.exists() && dir.parentFile!!.isDirectory)
        return dir
    }
    fun choices(base: File): Map<String,String> = synchronized(NotebookFiles.lock) {
        val choices = linkedMapOf(PROJECTS to "本地笔记 / 项目总览")
        fun add(key: String, label: String) {
            val dir = runCatching { folder(base,key) }.getOrNull() ?: return
            choices[key] = label
            for (f in dir.listFiles().orEmpty().filter { it.isDirectory && safe(it.name) }.sortedBy { it.name })
                add(key + "/" + f.name, label + " / " + f.name)
        }
        add("CircleNote","本地笔记")
        for (book in base.listFiles().orEmpty().sortedBy { it.name }) {
            if (!book.name.matches(Regex("import_[a-f0-9]{8}")) || book.canonicalFile != book.absoluteFile) continue
            val label = File(book,".label").takeIf { it.isFile && it.length()<1024 }?.readText()
            add(book.name, (label ?: "导入笔记") + " · " + book.name.takeLast(4))
        }
        choices
    }
}

internal class DeviceExchange(
    private val base: File, private val app: String, private val folders: Set<String>,
    private val writable: Boolean, private val label: String,
    private val atomic: (File,ByteArray) -> Unit, private val valid: () -> Boolean
) {
    companion object {
        const val MAX = 1_000_000
        private val formats = setOf("md","txt","html","markdown")
        private fun hash(b: ByteArray) = b.toByteString().sha256().hex()
        private fun fail(msg: String) = JSONObject().put("error",msg)
        private fun nameOK(s: String) = DeviceFolders.safe(s) && s.substringAfterLast('.', "").lowercase() in formats
    }
    private val session = UUID.randomUUID().toString()
    private class Conflict : Exception()
    private class Upload(val path:String,val revision:String,val sha:String,val size:Int) {
        val data = ByteArrayOutputStream()
        val id = UUID.randomUUID().toString()
        var until = System.nanoTime() + 90_000_000_000L
    }
    private var upload: Upload? = null
    class Removal(val path:String,val revision:String) {
        val id = UUID.randomUUID().toString()
        val until = System.nanoTime() + 300_000_000_000L
    }
    @Volatile var removal: Removal? = null
        private set
    private val receipts = mutableMapOf<String,String>()
    private fun expire() {
        removal?.let { if (System.nanoTime() >= it.until) { receipts[it.id]="expired"; removal=null } }
        upload?.let { if (System.nanoTime() >= it.until) upload=null }
    }
    private class Snapshot(val source:String,val version:String?,current:String,val format:String) {
        val bytes = current.toByteArray()
        val sha = hash(bytes)
        val revision = hash((version.orEmpty() + "/" + hash(source.toByteArray()) + "/" + sha).toByteArray())
    }
    private inner class Note(val path: String) {
        val dir = path.substringBeforeLast('/',"")
        val name = path.substringAfterLast('/')
        init { require(dir in folders && nameOK(name) && path.length < 1024) }
        val file = File(DeviceFolders.folder(base,dir),name)
        val relative = path.substringAfter('/')
        val book = File(base.canonicalFile,path.substringBefore('/'))
        val history = NoteHistory(File(book,".circlenote-history"),atomic)
        val ext = "."+file.extension.lowercase()
        init { require(file.absoluteFile == file.canonicalFile) }
        fun load(): Snapshot? {
            if (!file.exists()) return null
            require(file.isFile && file.length() <= MAX)
            val data = file.readBytes()
            val source = String(data,Charsets.UTF_8)
            require(source.toByteArray().contentEquals(data))
            val version = history.list(relative).currentId
            val item = version?.let { history.read(relative,it) }
            return Snapshot(source,version,item?.content ?: source,item?.version?.format ?: ext)
                .also { require(it.bytes.size <= MAX) }
        }
        fun checkVersion(revision:String): Snapshot? {
            val old = load()
            if ((old?.revision ?: "new") != revision) throw Conflict()
            return old
        }
        fun save(u:Upload): JSONObject {
            val raw = u.data.toByteArray()
            val content = String(raw,Charsets.UTF_8)
            require(raw.size==u.size && hash(raw)==u.sha && raw.contentEquals(content.toByteArray()))
            require(content.isNotBlank() && !content.contains('\u0000'))
            val old = checkVersion(u.revision)
            val fmt = old?.format ?: ext
            if (fmt == ".html") {
                require(Regex("<(html|body|article|main|section|h[1-6]|p|div|table|ul)(\\s|>)",RegexOption.IGNORE_CASE).containsMatchIn(content))
                require(org.jsoup.Jsoup.parse(content).body().text().isNotBlank())
            }
            require(valid())
            if (old == null) {
                require(history.list(relative).currentId == null)
                NotebookFiles(book).create(relative,content)
            } else if (old.sha != u.sha) {
                // A rendered version may differ from the source type. Keep the original in that case.
                val replace: ((String)->Unit)? = if (fmt == ext) ({ s -> atomic(file,s.toByteArray()) }) else null
                history.save(relative,u.id.replace("-",""),old.version,old.version,content,fmt,
                    "$label · 电脑修改","""{"kind":"trusted-device"}""",old.source,ext,
                    String(old.bytes,Charsets.UTF_8),replace)
            }
            val saved = requireNotNull(load())
            check(saved.sha==u.sha)
            return JSONObject().put("status","saved").put("revision",saved.revision).put("sha256",saved.sha)
        }
    }

    fun run(req: JSONObject): JSONObject = synchronized(NotebookFiles.lock) {
        try {
            expire()
            if (!valid()) return@synchronized fail("expired")
            val tool = req.getString("tool")
            if (tool=="info") return@synchronized JSONObject().put("app",app).put("session",session)
                .put("folders",JSONArray(folders.toList())).put("mode",if(writable) "write" else "read")
                .put("label",label).put("maxBytes",MAX)
            if (req.optString("session") != session) return@synchronized fail("reconnect")
            if (!writable && tool !in listOf("list","read")) return@synchronized fail("readonly")
            val a = req.getJSONObject("args")
            fun path() = a.getString("path")
            fun revision() = a.getString("revision")
            fun id() = a.getString("id")
            when(tool) {
                "list" -> {
                    val key = a.getString("folder")
                    require(key in folders)
                    val files = DeviceFolders.folder(base,key).listFiles().orEmpty().filter {
                        it.isFile && nameOK(it.name) && it.absoluteFile == it.canonicalFile
                    }.map { it.name }.sorted()
                    val start = a.getInt("offset")
                    require(start in 0..files.size)
                    JSONObject().put("files",JSONArray(files.drop(start).take(48))).put("count",files.size)
                }
                "read" -> {
                    val state = Note(path()).load() ?: return@synchronized fail("not_found")
                    val pos = a.getInt("offset")
                    require(pos in 0..state.bytes.size)
                    if ((pos!=0 || revision().isNotEmpty()) && revision()!=state.revision) throw Conflict()
                    JSONObject().put("bytes",state.bytes.size).put("sha256",state.sha).put("revision",state.revision)
                        .put("format",state.format).put("data",state.bytes.copyOfRange(pos,
                            minOf(pos+48000,state.bytes.size)).toByteString().base64())
                }
                "begin" -> {
                    if (upload!=null) return@synchronized fail("busy")
                    val u = Upload(path(),revision(),a.getString("sha256"),a.getInt("bytes"))
                    require(u.size in 1..MAX && u.sha.matches(Regex("[0-9a-f]{64}")))
                    Note(u.path).checkVersion(u.revision)
                    upload=u
                    JSONObject().put("id",u.id)
                }
                "chunk","save","cancel" -> {
                    val u = requireNotNull(upload)
                    require(id()==u.id)
                    if(tool=="chunk") {
                        val part = requireNotNull(a.getString("data").decodeBase64()).toByteArray()
                        require(part.size in 1..48000 && a.getInt("offset")==u.data.size() && u.data.size()+part.size<=u.size)
                        u.data.write(part)
                        u.until=System.nanoTime()+90_000_000_000L
                        JSONObject().put("offset",u.data.size())
                    } else {
                        upload=null
                        if(tool=="save") Note(u.path).save(u) else JSONObject().put("status","cancelled")
                    }
                }
                "delete" -> {
                    if (removal!=null) return@synchronized fail("busy")
                    requireNotNull(Note(path()).checkVersion(revision()))
                    val r=Removal(path(),revision())
                    removal=r
                    receipts[r.id]="pending"
                    JSONObject().put("status","pending").put("id",r.id)
                }
                "status" -> JSONObject().put("status",receipts[id()] ?: "unknown")
                else -> fail("forbidden")
            }
        } catch (_: Conflict) { fail("version_changed") }
          catch (_: Exception) { fail("invalid_or_unavailable") }
    }

    /** Called only from the native phone dialog. Trash token stays on this phone. */
    fun decide(r: Removal, accept: Boolean): String = synchronized(NotebookFiles.lock) {
        expire()
        if (!valid() || removal !== r) return@synchronized "expired"
        removal=null
        val result = if(!accept) "rejected" else try {
            val n = Note(r.path)
            val s = requireNotNull(n.checkVersion(r.revision))
            require(valid())
            NotebookFiles(n.book).delete(n.relative,s.source)
            "deleted"
        } catch (_:Conflict) { "version_changed" } catch (_:Exception) { "failed" }
        receipts[r.id]=result
        result
    }
}
