package com.circlenote.standalone

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.util.AtomicFile
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.util.UUID

/** App-private notebooks. SAF imports are copies; writes never alter the selected source. */
@CapacitorPlugin(name = "LocalNotebook")
class LocalNotebookPlugin : Plugin() {
    private val lock = NotebookFiles.lock
    private val worker = java.util.concurrent.Executors.newSingleThreadExecutor()
    private val extensions = setOf("md", "markdown", "txt", "html", "png", "jpg", "jpeg", "gif", "webp", "svg", "css", "woff", "woff2")
    private val noteExtensions = setOf("md", "markdown", "txt", "html")
    private val base: File get() = File(context.filesDir, "notebooks")
    private fun work(call: PluginCall, block: () -> JSObject) {
        worker.execute { try { call.resolve(synchronized(lock) { initialize(); installBundledNotes(); block() }) } catch (e: Exception) { call.reject(e.message ?: "本地文件操作失败", e) } }
    }
    private fun initialize() {
        base.mkdirs()
        val root = File(base, "CircleNote")
        if (root.exists()) {
            if(!File(root,".guide-015").exists()||!File(root,".guide-017").exists()||!File(root,".guide-0115").exists()){
                val guide=context.assets.open("seed-notes/00-开始使用.html").bufferedReader().use{it.readText()}
                val guides = GuideUpdate()
                guides.ensure(root,guide,::write)
                guides.retireLegacy(root,guide,::write)
                guides.current(root,guide,::write)
            }
            return
        }
        val stage = File(base, ".seed")
        stage.deleteRecursively(); stage.mkdirs()
        copyAssets("seed-notes", stage)
        check(stage.renameTo(root)) { "无法初始化本地笔记" }
        File(root,".guide-015").writeText("0.1.5")
        File(root,".guide-017").writeText("0.1.7")
        File(root,"00-开始使用.html").renameTo(File(root,"00-当前使用指南.html"))
        File(root,".guide-0115").writeText("0.1.15")
    }
    // Optional private build content. An upgrade only fills files missing on first import.
    private var bundledChecked = false
    private fun installBundledNotes() {
        if (bundledChecked) return
        val root = File(base, "CircleNote")
        val pack = "timeline-notes"
        val marker = File(root, ".timeline-notes-v1")
        if (!marker.exists() && !context.assets.list(pack).isNullOrEmpty()) {
            fun fill(folder: String, relative: String) {
                for (name in context.assets.list(folder).orEmpty()) {
                    val asset = "$folder/$name"
                    val path = if (relative.isEmpty()) name else "$relative/$name"
                    if (!context.assets.list(asset).isNullOrEmpty()) fill(asset, path)
                    else {
                        val file = child(root, path)
                        if (!file.exists()) context.assets.open(asset).bufferedReader().use { write(file, it.readText()) }
                    }
                }
            }
            fill(pack, "")
            marker.writeText("1")
        }
        bundledChecked = true
    }
    private fun copyAssets(asset: String, dest: File) {
        for (name in context.assets.list(asset).orEmpty()) {
            val path = "$asset/$name"
            if (context.assets.list(path).orEmpty().isNotEmpty()) { val dir = File(dest, name); dir.mkdirs(); copyAssets(path, dir) }
            else context.assets.open(path).use { input -> File(dest, name).outputStream().use { input.copyTo(it) } }
        }
    }
    private fun project(id: String): File {
        require(id.matches(Regex("[A-Za-z0-9_-]{1,100}"))) { "无效的笔记本编号" }
        val dir = File(base, id)
        require(dir.isDirectory) { "本地笔记本不存在" }
        return dir
    }
    private fun child(root: File, path: String): File {
        require(path.isNotBlank() && path.length < 1024 && path.split('/').none { it.isBlank() || it.startsWith('.') } && !path.contains('\\') && path.none { it.code < 32 }) { "无效的文件路径" }
        val file = File(root, path).canonicalFile
        require(file.path.startsWith(root.canonicalPath + File.separator)) { "文件路径超出笔记本" }
        require(file.extension.lowercase() in extensions) { "不支持的文件格式" }
        return file
    }
    private fun projectInfo(dir: File): JSObject = JSObject().put("id", dir.name).put("name", if (dir.name == "CircleNote") "本地笔记" else File(dir, ".label").takeIf { it.isFile }?.readText() ?: dir.name).put("kind", "local").put("path", dir.name).put("assetRoot", "file://${dir.absolutePath}")
    @PluginMethod fun projects(call: PluginCall) = work(call) {
        val dirs = base.listFiles().orEmpty().filter { it.isDirectory && !it.name.startsWith('.') }.sortedBy { if (it.name == "CircleNote") "" else it.name }
        JSObject().put("projects", JSArray(dirs.map { projectInfo(it) }))
    }
    private fun tree(dir: File, root: File): JSObject {
        val path = dir.relativeTo(root).invariantSeparatorsPath
        val node = JSObject().put("name", dir.name).put("path", if (path == "") "" else path).put("type", if (dir.isDirectory) "dir" else "file")
        if (dir.isDirectory) node.put("children", JSArray(dir.listFiles().orEmpty().filter { !it.name.startsWith('.') && (it.isDirectory || it.extension.lowercase() in extensions) }.sortedBy { it.name }.map { tree(it, root) }))
        else node.put("ext", ".${dir.extension.lowercase()}").put("mtime", dir.lastModified() / 1000.0)
        return node
    }
    @PluginMethod fun tree(call: PluginCall) = work(call) { val root = project(call.getString("projectId") ?: ""); JSObject().put("tree", tree(root, root)).put("guideMoves", File(root,".guide-0115-moves.json").takeIf { it.isFile }?.let { org.json.JSONObject(it.readText()) } ?: org.json.JSONObject()) }
    @PluginMethod fun read(call: PluginCall) = work(call) {
        val file = child(project(call.getString("projectId") ?: ""), call.getString("path") ?: "")
        require(file.isFile && file.extension.lowercase() in noteExtensions && file.length() <= 8 * 1024 * 1024) { "笔记不存在或超过 8 MB" }
        JSObject().put("content", file.readText()).put("ext", ".${file.extension.lowercase()}").put("mtime", file.lastModified() / 1000.0).put("editable", true)
    }
    private fun write(file: File, content: String) {
        val bytes = content.toByteArray(Charsets.UTF_8)
        require(bytes.size <= 8 * 1024 * 1024 && file.extension.lowercase() in noteExtensions) { "笔记过大或格式不支持" }
        file.parentFile!!.mkdirs()
        val atomic = AtomicFile(file)
        val stream = atomic.startWrite()
        try { stream.write(bytes); atomic.finishWrite(stream) } catch (e: Exception) { atomic.failWrite(stream); throw e }
    }
    private fun schedulePrimarySync(projectId: String) {
        if (projectId == "CircleNote") NotebookSyncManager.scheduleIfConnected(context)
    }
    @PluginMethod fun save(call: PluginCall) = work(call) {
        val projectId = call.getString("projectId") ?: ""
        val file = child(project(projectId), call.getString("path") ?: "")
        require(file.isFile && file.length() <= 8 * 1024 * 1024) { "笔记不可访问" }
        require(file.readText() == call.getString("expectedContent")) { "笔记已被其他操作修改；草稿已保留，请重新读取" }
        write(file, call.getString("content") ?: "")
        schedulePrimarySync(projectId)
        JSObject().put("mtime", file.lastModified() / 1000.0)
    }
    @PluginMethod fun create(call: PluginCall) = work(call) {
        val projectId = call.getString("projectId") ?: "CircleNote"
        val res = JSObject(NotebookFiles(project(projectId)).create(call.getString("path") ?: "", call.getString("content") ?: "").toString())
        schedulePrimarySync(projectId)
        res
    }
    @PluginMethod fun deleteNote(call: PluginCall) = work(call) {
        val projectId = call.getString("projectId") ?: ""
        val res = JSObject(NotebookFiles(project(projectId)).delete(call.getString("path") ?: "", call.getString("expectedContent") ?: "").toString())
        schedulePrimarySync(projectId)
        res
    }
    @PluginMethod fun restoreDeleted(call: PluginCall) = work(call) {
        val projectId = call.getString("projectId") ?: ""
        val res = JSObject(NotebookFiles(project(projectId)).restore(call.getString("receipt") ?: "").toString())
        schedulePrimarySync(projectId)
        res
    }
    @PluginMethod fun importFolder(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        startActivityForResult(call, intent, "folderChosen")
    }
    @ActivityCallback private fun folderChosen(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) { call.resolve(JSObject().put("cancelled", true)); return }
        work(call) {
            val id = "import_${UUID.randomUUID().toString().take(8)}"
            val stage = File(base, ".$id"); stage.mkdirs()
            try {
                val counter = longArrayOf(0, 0, 0)
                val rootId = DocumentsContract.getTreeDocumentId(uri)
                copyDocuments(uri, rootId, stage, counter, 0)
                require(counter[0] > 0) { "选中的目录没有可导入的笔记或资源" }
                val rootUri = DocumentsContract.buildDocumentUriUsingTree(uri, rootId)
                context.contentResolver.query(rootUri, arrayOf(DocumentsContract.Document.COLUMN_DISPLAY_NAME), null, null, null)?.use { cursor -> if (cursor.moveToFirst()) File(stage, ".label").writeText(cursor.getString(0) ?: "导入笔记") }
                val target = File(base, id)
                check(stage.renameTo(target)) { "无法完成目录导入" }
                JSObject().put("project", projectInfo(target)).put("files", counter[0]).put("skipped", counter[2])
            } catch (e: Exception) { stage.deleteRecursively(); throw e }
        }
    }
    private fun copyDocuments(treeUri: Uri, parentId: String, dest: File, counter: LongArray, depth: Int) {
        require(depth <= 20) { "目录层级过深" }
        val children = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentId)
        val fields = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME, DocumentsContract.Document.COLUMN_MIME_TYPE)
        context.contentResolver.query(children, fields, null, null, null)?.use { cursor ->
            while (cursor.moveToNext()) {
                val id = cursor.getString(0); val name = cursor.getString(1) ?: ""; val mime = cursor.getString(2)
                if (name.isBlank() || name.startsWith('.') || name.contains('/') || name.contains('\\') || name.any { it.code < 32 }) { counter[2]++; continue }
                if (mime == DocumentsContract.Document.MIME_TYPE_DIR) {
                    val next = File(dest, name); next.mkdirs(); copyDocuments(treeUri, id, next, counter, depth + 1)
                } else {
                    if (name.substringAfterLast('.').lowercase() !in extensions) { counter[2]++; continue }
                    require(counter[0] < 1500) { "目录超过 1500 个文件，请选择较小的目录" }
                    val doc = DocumentsContract.buildDocumentUriUsingTree(treeUri, id)
                    val input = context.contentResolver.openInputStream(doc) ?: throw IllegalStateException("文件无法读取：$name")
                    val maxSize = if (name.substringAfterLast('.').lowercase() in noteExtensions) 8L * 1024 * 1024 else 32L * 1024 * 1024
                    input.use { stream -> File(dest, name).outputStream().use { output ->
                        val buffer = ByteArray(32768); var fileSize = 0L
                        while (true) { val n = stream.read(buffer); if (n < 0) break; fileSize += n; counter[1] = counter[1] + n.toLong()
                            require(fileSize <= maxSize && counter[1] <= 128L * 1024 * 1024) { "导入大小超限；单次目录最多 128 MB" }; output.write(buffer, 0, n) }
                    } }
                    counter[0]++
                }
            }
        } ?: throw IllegalStateException("无法读取选中的目录")
    }
    @PluginMethod fun export(call: PluginCall) {
        val content = call.getString("content") ?: ""
        if (content.toByteArray().size > 8 * 1024 * 1024) { call.reject("导出笔记过大"); return }
        val name = (call.getString("name") ?: "笔记.html").substringAfterLast('/').substringAfterLast('\\')
        startActivityForResult(call, Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(when(name.substringAfterLast('.').lowercase()){ "html","htm" -> "text/html"; "md","markdown" -> "text/markdown"; "txt" -> "text/plain"; "json" -> "application/json"; else -> "application/octet-stream" }).putExtra(Intent.EXTRA_TITLE, name), "exportChosen")
    }
    @ActivityCallback private fun exportChosen(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        if (result.resultCode != Activity.RESULT_OK || uri == null) { call.resolve(JSObject().put("cancelled", true)); return }
        work(call) { val stream = context.contentResolver.openOutputStream(uri, "wt") ?: throw IllegalStateException("无法写入导出位置"); stream.use { it.write((call.getString("content") ?: "").toByteArray(Charsets.UTF_8)) }; JSObject().put("saved", true) }
    }
    private fun history(dir: File) = NoteHistory(File(dir, ".circlenote-history"), { file, bytes ->
        file.parentFile!!.mkdirs()
        val atomic=AtomicFile(file);val output=atomic.startWrite()
        try { output.write(bytes);atomic.finishWrite(output) } catch(e:Exception) { atomic.failWrite(output);throw e }
    }, { file -> AtomicFile(file).readFully() })
    private fun versionInfo(v:NoteHistory.Version):JSObject = JSObject().put("id",v.id).put("number",v.number).put("parentId",v.parentId?:org.json.JSONObject.NULL).put("restoredFrom",org.json.JSONObject.NULL).put("created",v.created).put("title",v.title).put("format",v.format).put("sha256",v.sha256).put("provenance",org.json.JSONObject(v.provenance))
    private fun ledgerInfo(ledger:NoteHistory.Ledger):JSObject = JSObject().put("currentId",ledger.currentId?:org.json.JSONObject.NULL).put("versions",JSArray(ledger.versions.sortedByDescending { it.number }.map { versionInfo(it) }))
    @PluginMethod fun artifactsList(call:PluginCall)=work(call) {
        val store=history(project(call.getString("projectId")?:""));val books=JSObject()
        store.listAll().forEach { (path,ledger) -> books.put(path,ledgerInfo(ledger)) }
        JSObject().put("artifacts",books)
    }
    @PluginMethod fun artifactRead(call:PluginCall)=work(call) {
        val projectId=call.getString("projectId")?:"";val root=project(projectId);val path=call.getString("path")?:""
        val detail=history(root).read(path,call.getString("versionId")?:"")
        versionInfo(detail.version).put("content",detail.content).put("source",JSObject().put("projectId",projectId).put("path",path).put("format",detail.sourceFormat).put("content",detail.sourceContent))
    }
    @PluginMethod fun artifactSave(call:PluginCall)=work(call) {
        val projectId=call.getString("projectId")?:""
        val root=project(projectId);val path=call.getString("path")?:"";val original=child(root,path)
        require(original.isFile&&original.length()<=8L*1024*1024) { "来源笔记不可访问" }
        require(call.data.has("expectedCurrent")) { "缺少当前版本校验" }
        val store=history(root);val provenance=call.getObject("provenance")?.toString()?:"{}"
        val update=call.getBoolean("updateSource",false)?:false
        val originalContent=AtomicFile(original).readFully().toString(Charsets.UTF_8)
        val format=call.getString("format")?:".html"
        val requestId=call.getString("requestId")?:""
        val expectedSource=call.getString("expectedSource")
        val content=call.getString("content")?:""
        if(update){
            require(expectedSource!=null&&format==".${original.extension.lowercase()}") { "缺少原文校验或文件格式不匹配" }
            val duplicate=store.list(path).versions.find { it.requestId==requestId }
            require(originalContent==expectedSource||(duplicate!=null&&store.list(path).currentId==duplicate.id&&originalContent==content)) { "文件已被另外修改；原文件保留，请重新读取后再试" }
        }
        val backup=org.json.JSONObject().put("kind",if(call.getString("expectedCurrent")==null)"source-snapshot" else "before-revision")
        call.getString("annotationSession")?.let { require(it.toByteArray().size<=100*1024);org.json.JSONObject(it);backup.put("annotationSession",it) }
        val replace:((String)->Unit)?=if(update)({ value ->
            val atomic=AtomicFile(original);val output=atomic.startWrite()
            try{output.write(value.toByteArray(Charsets.UTF_8));atomic.finishWrite(output)}catch(e:Exception){atomic.failWrite(output);throw e}
        })else null
        val version=store.save(path,requestId,call.getString("expectedCurrent"),call.getString("parentId"),content,format,call.getString("title")?:"",provenance,originalContent,".${original.extension.lowercase()}",call.getString("expectedContent"),replace,backup.toString())
        schedulePrimarySync(projectId)
        JSObject().put("version",versionInfo(version)).put("ledger",ledgerInfo(store.list(path)))
    }
    @PluginMethod fun artifactActivate(call:PluginCall)=work(call) {
        require(call.data.has("expectedCurrent")) { "缺少当前版本校验" }
        val projectId=call.getString("projectId")?:""
        val store=history(project(projectId));val path=call.getString("path")?:""
        val version=store.activate(path,call.getString("requestId")?:"",call.getString("expectedCurrent"),call.getString("versionId")?:"")
        schedulePrimarySync(projectId)
        JSObject().put("version",versionInfo(version)).put("ledger",ledgerInfo(store.list(path)))
    }

    override fun handleOnDestroy() { worker.shutdown(); super.handleOnDestroy() }
}
