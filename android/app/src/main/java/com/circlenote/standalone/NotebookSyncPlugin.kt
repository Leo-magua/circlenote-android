package com.circlenote.standalone

import android.content.Context
import android.util.AtomicFile
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

internal class NotebookSyncManager(private val ctx: Context) {
    companion object {
        private val syncLock = Any()
        @Volatile private var lastError = ""
        @Volatile private var syncing = false

        fun scheduleIfConnected(ctx: Context) {
            runCatching {
                val mgr = NotebookSyncManager(ctx.applicationContext)
                if (mgr.source() != null && mgr.connected) {
                    VaultSyncJobService.schedule(ctx.applicationContext)
                }
            }
        }

        fun syncIfConnected(ctx: Context): SyncReport? {
            val mgr = NotebookSyncManager(ctx.applicationContext)
            if (mgr.source() == null || !mgr.connected) return null
            return mgr.syncNow(force = false)
        }
    }

    private val app = ctx.applicationContext
    private val prefs = app.getSharedPreferences("notebook-primary-sync-v1", Context.MODE_PRIVATE)
    private val credential = EncryptedGitHubToken(app, "-primary-sync")
    private val primaryRoot = File(app.filesDir, "notebooks/CircleNote")
    private val annCacheRoot = File(app.noBackupFilesDir, "primary-sync-annotations")

    private fun atomicWrite(file: File, bytes: ByteArray) {
        file.parentFile?.mkdirs()
        val atomic = AtomicFile(file)
        val out = atomic.startWrite()
        try {
            out.write(bytes)
            atomic.finishWrite(out)
        } catch (e: Exception) {
            atomic.failWrite(out)
            throw e
        }
    }

    private fun atomicRead(file: File): ByteArray = AtomicFile(file).readFully()

    fun source(): ProjectSource? {
        val raw = prefs.getString("source", null) ?: return null
        return runCatching { ProjectSource.parse(JSONObject(raw)) }.getOrNull()
    }

    val connected get() = credential.connected

    fun configure(next: ProjectSource) {
        val old = source()
        if (old != null && old.id != next.id) {
            credential.clear()
        }
        check(prefs.edit().putString("source", next.json().toString()).commit())
    }

    fun remember(token: String) = credential.remember(token)

    fun disconnect(remove: Boolean) {
        credential.clear()
        lastError = ""
        if (remove) {
            check(prefs.edit().remove("source").remove("lastSyncAt").remove("headSha").remove("lastSummary").commit())
        }
    }

    fun cloud(source: ProjectSource = requireNotNull(source()), secret: String = credential.token()): CloudVault =
        if (source.isVault) {
            VaultCloud({ method, route, body -> vaultApi(source.endpoint, secret, method, route, body) }, source)
        } else {
            ProjectCloud(
                { method, repoPath, body -> githubApi(source, secret, method, repoPath, body) },
                { Base64.encodeToString(it, Base64.NO_WRAP) },
                { Base64.decode(it, Base64.DEFAULT) },
                source,
            )
        }

    private fun engine(source: ProjectSource, api: CloudVault = cloud(source)) =
        LocalVaultSync(primaryRoot, source.id, api, ::atomicWrite, ::atomicRead)

    fun statusJson(): JSObject {
        val src = source()
        val obj = JSObject()
            .put("configured", src != null)
            .put("connected", src != null && connected)
            .put("syncing", syncing)
            .put("lastSyncAt", prefs.getLong("lastSyncAt", 0L))
            .put("headSha", prefs.getString("headSha", "") ?: "")
            .put("lastError", lastError)
            .put("lastSummary", prefs.getString("lastSummary", "") ?: "")
        if (src != null) {
            obj.put("id", src.id)
                .put("provider", src.provider)
                .put("label", src.label)
                .put("repo", src.repo)
                .put("branch", src.branch)
                .put("endpoint", src.endpoint)
                .put("folder", src.folder)
        }
        return obj
    }

    fun syncNow(force: Boolean = false): SyncReport = synchronized(syncLock) {
        val src = source() ?: throw ProjectFailure("尚未配置云端双向同步。")
        if (!connected) throw ProjectFailure("尚未连接云端同步令牌。")
        syncing = true
        try {
            val report = engine(src).sync(force = force)
            lastError = report.errors.firstOrNull().orEmpty()
            val summary = buildSummary(report)
            val editor = prefs.edit().putLong("lastSyncAt", report.syncedAt)
            if (!report.headSha.isNullOrBlank()) editor.putString("headSha", report.headSha)
            if (summary.isNotEmpty()) editor.putString("lastSummary", summary)
            editor.apply()
            report
        } catch (e: Exception) {
            lastError = (e as? ProjectFailure)?.message ?: "网络不可用，已保留本机修改"
            throw e
        } finally {
            syncing = false
        }
    }

    private fun buildSummary(r: SyncReport): String {
        val parts = mutableListOf<String>()
        if (r.pushed > 0) parts.add("上传 ${r.pushed}")
        if (r.pulled > 0) parts.add("更新 ${r.pulled}")
        if (r.deletedLocal > 0) parts.add("移入回收站 ${r.deletedLocal}")
        if (r.deletedRemote > 0) parts.add("云端删除 ${r.deletedRemote}")
        if (r.conflicts.isNotEmpty()) parts.add("保留冲突副本 ${r.conflicts.size}")
        return parts.joinToString(" · ")
    }

    private fun annCacheFile(path: String): File {
        require(validProject(path))
        return File(annCacheRoot, "$path.json")
    }

    private fun readCachedAnnotations(path: String): AnnotationSnapshot? {
        val f = annCacheFile(path)
        if (!f.exists() && !File(f.path + ".bak").exists()) return null
        return runCatching {
            val obj = JSONObject(String(atomicRead(f), Charsets.UTF_8))
            AnnotationSnapshot(
                sha = obj.optString("sha").takeIf { it.isNotBlank() },
                revision = obj.optInt("revision", 0),
                annotations = obj.optJSONArray("annotations") ?: JSONArray(),
            )
        }.getOrNull()
    }

    private fun cacheAnnotations(path: String, snap: AnnotationSnapshot) {
        val payload = JSONObject()
            .put("sha", snap.sha ?: "")
            .put("revision", snap.revision)
            .put("annotations", snap.annotations)
            .toString()
        atomicWrite(annCacheFile(path), payload.toByteArray(Charsets.UTF_8))
    }

    fun readAnnotations(path: String, force: Boolean = false): AnnotationSnapshot {
        require(validProject(path))
        val src = source()
        if (src == null || !connected) {
            return readCachedAnnotations(path) ?: AnnotationSnapshot(null, 0, JSONArray())
        }
        val eng = engine(src)
        if (!force && !eng.hasKnownAnnotations(path)) {
            val cached = readCachedAnnotations(path)
            if (cached == null || cached.annotations.length() == 0) {
                return AnnotationSnapshot(null, 0, JSONArray())
            }
        }
        return try {
            val fresh = cloud(src).readAnnotations(path)
            cacheAnnotations(path, fresh)
            eng.recordAnnotationPresence(path, fresh.annotations.length() > 0)
            fresh
        } catch (e: Exception) {
            readCachedAnnotations(path) ?: throw (e as? ProjectFailure ?: ProjectFailure("无法读取云端批注。"))
        }
    }

    fun writeAnnotations(path: String, changes: JSONArray, importLegacy: Boolean = false): AnnotationSnapshot {
        require(validProject(path))
        val src = source() ?: throw ProjectFailure("尚未配置云端同步。")
        if (!connected) throw ProjectFailure("未连接云端，批注暂存在本机。")
        val fresh = cloud(src).writeAnnotations(path, changes, importLegacy)
        cacheAnnotations(path, fresh)
        engine(src).recordAnnotationPresence(path, fresh.annotations.length() > 0)
        return fresh
    }
}

@CapacitorPlugin(name = "NotebookSync")
class NotebookSyncPlugin : Plugin() {
    private val manager by lazy { NotebookSyncManager(context.applicationContext) }
    private val worker = Executors.newSingleThreadExecutor()
    private val annWorker = Executors.newSingleThreadExecutor()

    private fun run(call: PluginCall, executor: java.util.concurrent.ExecutorService = worker, task: () -> Unit) {
        executor.execute {
            try { task() }
            catch (e: ProjectFailure) { call.reject(e.message) }
            catch (e: IllegalArgumentException) { call.reject(e.message ?: "参数无效。") }
            catch (_: Exception) { call.reject("云端同步暂不可用，本机笔记已保留。") }
        }
    }

    override fun handleOnDestroy() {
        worker.shutdown()
        annWorker.shutdown()
        super.handleOnDestroy()
    }

    @PluginMethod fun status(call: PluginCall) = run(call) {
        call.resolve(manager.statusJson())
    }

    @PluginMethod fun configure(call: PluginCall) = run(call) {
        val data = JSONObject(call.data.toString()).put("autoSync", true)
        val source = try { ProjectSource.parse(data) }
            catch (e: Exception) { throw ProjectFailure(e.message ?: "请填写有效的私有云地址或 GitHub 仓库配置。") }
        manager.configure(source)
        call.resolve(manager.statusJson())
    }

    @PluginMethod fun connect(call: PluginCall) {
        val source = manager.source() ?: return call.reject("请先保存同步配置。")
        val onAccept: (String) -> Unit = { value ->
            run(call) {
                val latest = manager.source() ?: throw ProjectFailure("同步配置已移除。")
                manager.cloud(latest, value).syncIndex(null)
                manager.remember(value)
                val report = manager.syncNow(force = true)
                val res = manager.statusJson()
                res.put("report", report.json())
                call.resolve(res)
            }
        }
        if (source.isVault) {
            promptVaultToken(activity, source.displayLocation, source.folder, { call.resolve(manager.statusJson()) }, onAccept)
        } else {
            promptGitHubToken(activity, source.repo, source.branch, false, { call.resolve(manager.statusJson()) }, onAccept)
        }
    }

    @PluginMethod fun disconnect(call: PluginCall) = run(call) {
        manager.disconnect(call.getBoolean("remove") == true)
        call.resolve(manager.statusJson())
    }

    @PluginMethod fun syncNow(call: PluginCall) = run(call) {
        val force = call.getBoolean("force") == true
        val report = manager.syncNow(force = force)
        runCatching { VaultSyncJobService.flushAttachedSources(context) }
        val res = JSObject(report.json().toString())
        res.put("status", manager.statusJson())
        call.resolve(res)
    }

    @PluginMethod fun readAnnotations(call: PluginCall) = run(call, annWorker) {
        val path = call.getString("path").orEmpty()
        val force = call.getBoolean("force") == true
        val snap = manager.readAnnotations(path, force)
        call.resolve(JSObject().put("revision", snap.revision).put("annotations", snap.annotations))
    }

    @PluginMethod fun writeAnnotations(call: PluginCall) = run(call, annWorker) {
        val path = call.getString("path").orEmpty()
        val changes = call.getArray("changes") ?: JSONArray()
        val importLegacy = call.getBoolean("importLegacy") == true
        val snap = manager.writeAnnotations(path, changes, importLegacy)
        call.resolve(JSObject().put("revision", snap.revision).put("annotations", snap.annotations))
    }
}
