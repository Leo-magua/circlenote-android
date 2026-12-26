package com.circlenote.standalone

import android.content.Intent
import android.net.Uri
import android.text.InputType
import android.view.View
import android.view.WindowManager
import android.widget.EditText
import androidx.appcompat.app.AlertDialog
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

@CapacitorPlugin(name = "ProjectPages")
class ProjectPagesPlugin : Plugin() {
    private val catalog by lazy { ProjectCatalog(context.applicationContext) }
    private val worker = Executors.newSingleThreadExecutor()
    private val documents = Executors.newSingleThreadExecutor()
    private val sync = Executors.newSingleThreadExecutor()
    private fun run(call: PluginCall, online: Boolean = false, file: Boolean = false, task: () -> Unit) {
        val executor = if (file) documents else if (online) sync else worker
        executor.execute {
            try { task() }
            catch (e: ProjectFailure) { call.reject(e.message) }
            catch (_: Exception) { call.reject("无法操作云端目录，请检查配置、路径和网络。") }
        }
    }
    override fun handleOnDestroy() { worker.shutdown(); documents.shutdown(); sync.shutdownNow(); super.handleOnDestroy() }

    private fun providerLabel(source: ProjectSource) = if (source.isVault) "私有云" else "GitHub"

    @PluginMethod fun directories(call: PluginCall) = run(call, call.getBoolean("refresh") == true) {
        val dirs = JSONArray()
        val force = call.getBoolean("force") == true
        for (source in catalog.sources()) {
            val store = ProjectStore(context, source)
            val item = source.json().put("connected", store.connected)
            if (store.connected && call.getBoolean("refresh") == true) {
                try { store.refreshIndex(force = force) }
                catch (e: ProjectFailure) { item.put("error", e.message) }
                catch (_: Exception) { item.put("error", "目录同步失败，已保留上次列表。") }
            }
            store.headSha()?.let { item.put("headSha", it) }
            val syncedAt = store.syncedAt()
            if (syncedAt > 0L) item.put("syncedAt", syncedAt)
            val files = JSONArray()
            for (name in store.files()) {
                val entry = JSONObject().put("name", name).put("draft", store.hasDraft(name))
                    .put("cached", store.available(name))
                store.remoteSha(name)?.let { entry.put("sha", it) }
                files.put(entry)
            }
            dirs.put(item.put("files", files))
        }
        call.resolve(JSObject().put("sources", dirs))
    }

    private fun target(call: PluginCall): Pair<ProjectStore, String> {
        val store = ProjectStore(context, catalog.get(call.getString("id")))
        val name = call.getString("name").orEmpty()
        require(validProject(name) && name in store.files())
        return store to name
    }

    @PluginMethod fun read(call: PluginCall) = run(call, file = true) {
        val (store, name) = target(call)
        val force = call.getBoolean("force") == true
        val label = providerLabel(store.source)
        var page = store.cached(name)
        var status = "离线副本 · 请在设置中连接$label"
        if (store.connected) {
            try {
                val recentlySynced = System.currentTimeMillis() - store.syncedAt() < 5_000L
                if (!force && !recentlySynced) {
                    store.refreshIndex(force = false)
                }
                val indexedSha = store.remoteSha(name)
                if (!force && page != null && indexedSha != null && page.sha == indexedSha) {
                    status = label
                } else {
                    val fresh = store.cloud().read(name)
                    store.cacheWithSha(fresh)
                    page = fresh
                    status = label
                }
            } catch (e: Exception) {
                status = (e as? ProjectFailure)?.message ?: "同步失败，请检查网络后刷新"
                if (page != null) status = "离线副本 · $status"
            }
        }
        val draft = store.reconcile(name, page?.sha)
        if (page == null && draft == null) throw ProjectFailure(status)
        val result = JSObject()
            .put("html", page?.html.orEmpty())
            .put("sha", page?.sha.orEmpty())
            .put("status", status)
            .put("connected", store.connected)
            .put("provider", store.source.provider)
            .put("autoSync", store.source.autoSync)
        if (draft != null) result.put("draft", JSONObject().put("html", draft.html).put("base", draft.base))
        call.resolve(result)
    }

    @PluginMethod fun create(call: PluginCall) = run(call, file = true) {
        val store = ProjectStore(context, catalog.get(call.getString("id")))
        if (!store.connected) throw ProjectFailure("请先前往设置 → 云端笔记库连接来源。")
        val name = call.getString("name").orEmpty().trim()
        if (!validProject(name)) throw ProjectFailure("文件名无效，请使用 .md、.markdown、.html 或 .txt 后缀。")
        val content = call.getString("content") ?: ""
        val candidate = ProjectFile(name, content)
        val saved = try { store.cloud().create(candidate) }
        catch (e: ProjectFailure) { throw e }
        catch (_: java.io.IOException) { throw ProjectFailure("网络中断，未能确认新建。请刷新目录核对。") }
        store.recordFile(saved)
        call.resolve(JSObject().put("name", saved.name).put("sha", saved.sha))
    }

    @PluginMethod fun deleteNote(call: PluginCall) = run(call, file = true) {
        val (store, name) = target(call)
        if (!store.connected) throw ProjectFailure("请先前往设置 → 云端笔记库连接来源。")
        val expectedSha = call.getString("sha").orEmpty().ifBlank { store.remoteSha(name).orEmpty() }
        if (expectedSha.isBlank()) throw ProjectFailure("缺少云端文件版本，请先刷新目录再删除。")
        val commit = try { store.cloud().delete(name, expectedSha) }
        catch (e: ProjectFailure) { throw e }
        catch (_: java.io.IOException) { throw ProjectFailure("网络中断，未确认是否已删除。请刷新目录核对。") }
        store.recordDeleted(name)
        call.resolve(JSObject().put("deleted", true).put("commit", commit))
    }

    // Preserve the SHA the user actually edited, including after a failed or offline save.
    @PluginMethod fun stage(call: PluginCall) = run(call) {
        val (store, name) = target(call)
        val base = call.getString("base").orEmpty()
        require(Regex("[a-f0-9]{40}").matches(base))
        val html = call.getString("html")
        if (html == null) store.discard(name)
        else {
            if (html.toByteArray().size > MAX_PROJECT) throw ProjectFailure("草稿超过 1 MB，未写入，请缩小后再试。")
            store.saveDraft(name, ProjectDraft(base, html))
            if (store.source.autoSync && store.connected) {
                val delayMs = if (store.source.isVault) 15_000L else 5 * 60_000L
                runCatching { VaultSyncJobService.schedule(context, delayMs) }
            }
        }
        call.resolve()
    }

    @PluginMethod fun publish(call: PluginCall) = run(call) {
        val (store, name) = target(call)
        val source = store.source
        val label = providerLabel(source)
        val draft = store.draft(name) ?: throw ProjectFailure("草稿不存在，请重新核对。")
        if (!store.connected) throw ProjectFailure("草稿已保留，请前往设置 → 云端笔记库连接$label。")
        if (draft.html != call.getString("html") || draft.base != call.getString("base"))
            throw ProjectFailure("草稿已变化，请重新打开文件。")
        val candidate = ProjectFile(name, draft.html)
        val silent = call.getBoolean("silent") == true && source.autoSync
        val commitNow = {
            run(call, file = true) {
                catalog.get(source.id)
                if (!store.connected || store.draft(name) != draft)
                    throw ProjectFailure("连接或草稿已变化，未提交。")
                val saved = try { store.cloud().update(candidate, draft.base) }
                catch (_: java.io.IOException) {
                    if (source.autoSync) runCatching { VaultSyncJobService.schedule(context) }
                    throw ProjectFailure("网络中断，尚未确认提交。草稿已保留，恢复网络后将自动补传。")
                }
                store.recordFile(saved)
                run(call) {
                    if (store.draft(name) == draft) store.discard(name)
                    call.resolve(JSObject().put("sha", saved.sha))
                }
            }
        }
        if (silent) {
            commitNow()
            return@run
        }
        val owner = activity
        owner.runOnUiThread {
            if (owner.isDestroyed || owner.isFinishing) { call.reject("已取消提交"); return@runOnUiThread }
            val location = if (source.isVault) source.displayLocation else "${source.repo} · ${source.branch}"
            AlertDialog.Builder(owner).setTitle("保存到$label？")
                .setMessage("$location\n${source.prefix}$name\n基于 ${draft.base.take(7)} 提交到$label。")
                .setNegativeButton("保留草稿") { _, _ -> call.resolve(JSObject().put("cancelled", true)) }
                .setOnCancelListener { call.resolve(JSObject().put("cancelled", true)) }
                .setPositiveButton("确认更新") { _, _ -> commitNow() }.show()
        }
    }

    @PluginMethod fun syncPending(call: PluginCall) = run(call, online = true) {
        val result = VaultSyncJobService.flushAll(context)
        if (result.failed > 0) runCatching { VaultSyncJobService.schedule(context) }
        call.resolve(JSObject()
            .put("synced", result.synced)
            .put("conflicts", result.conflicts)
            .put("failed", result.failed))
    }

    @PluginMethod fun readAnnotations(call: PluginCall) = run(call, file = true) {
        val (store, name) = target(call)
        val force = call.getBoolean("force") == true
        if (!store.connected) {
            val cached = store.cachedAnnotations(name)
            val result = JSObject()
                .put("revision", cached?.revision ?: 0)
                .put("annotations", cached?.annotations ?: JSONArray())
            call.resolve(result)
            return@run
        }
        if (!force && !store.hasRemoteAnnotations(name)) {
            val cached = store.cachedAnnotations(name)
            if (cached == null || cached.annotations.length() == 0) {
                call.resolve(JSObject().put("revision", 0).put("annotations", JSONArray()))
                return@run
            }
        }
        val snapshot = try {
            val fresh = store.cloud().readAnnotations(name)
            store.cacheAnnotations(name, fresh)
            store.recordAnnotationPresence(name, fresh.annotations.length() > 0)
            fresh
        } catch (e: Exception) {
            store.cachedAnnotations(name) ?: throw (e as? ProjectFailure ?: ProjectFailure("无法读取云端批注。"))
        }
        call.resolve(JSObject().put("revision", snapshot.revision).put("annotations", snapshot.annotations))
    }

    @PluginMethod fun writeAnnotations(call: PluginCall) = run(call, file = true) {
        val (store, name) = target(call)
        if (!store.connected) throw ProjectFailure("未连接云端，批注暂存在本机。")
        val changes = call.getArray("changes") ?: JSONArray()
        val importLegacy = call.getBoolean("importLegacy") == true
        val snapshot = try {
            store.cloud().writeAnnotations(name, changes, importLegacy)
        } catch (e: ProjectFailure) {
            throw e
        } catch (_: java.io.IOException) {
            throw ProjectFailure("网络中断，批注暂存在本机。")
        }
        store.cacheAnnotations(name, snapshot)
        store.recordAnnotationPresence(name, snapshot.annotations.length() > 0)
        call.resolve(JSObject().put("revision", snapshot.revision).put("annotations", snapshot.annotations))
    }

    @PluginMethod fun save(call: PluginCall) = run(call) {
        val source = try { ProjectSource.parse(call.data) }
            catch (e: Exception) { throw ProjectFailure(e.message ?: "请填写有效的云端仓库或私有云配置。") }
        val sources = catalog.sources()
        val editingId = call.getString("id")
        val existingById = editingId?.let { id -> sources.find { it.id == id } }
        val conflict = sources.find { it.uniqueKey == source.uniqueKey && it.id != editingId }
        if (conflict != null) throw ProjectFailure("此云端目录已存在，请直接编辑原配置。")
        if (existingById != null && existingById.id != source.id) ProjectStore(context, existingById).clear()
        catalog.save(if (existingById == null) sources + source else sources.map { if (it == existingById) source else it })
        call.resolve()
    }

    @PluginMethod fun disconnect(call: PluginCall) = run(call) {
        val source = catalog.get(call.getString("id"))
        ProjectStore(context, source).clear()
        if (call.getBoolean("remove") == true) catalog.save(catalog.sources().filterNot { it.id == source.id })
        call.resolve()
    }

    // Keep tokens in a secure native input. The UI receives directory metadata only.
    @PluginMethod fun connect(call: PluginCall) {
        val source = runCatching { catalog.get(call.getString("id")) }.getOrNull()
            ?: return call.reject("请先保存目录。")
        val onAccept: (String) -> Unit = { value ->
            run(call, online = true) {
                val store = ProjectStore(context, catalog.get(source.id))
                store.refreshIndex(store.cloud(value), force = true)
                catalog.get(source.id)
                store.remember(value)
                call.resolve()
            }
        }
        if (source.isVault) {
            promptVaultToken(activity, source.displayLocation, source.folder, { call.resolve() }, onAccept)
        } else {
            promptGitHubToken(activity, source.repo, source.branch, false, { call.resolve() }, onAccept)
        }
    }
}

internal fun promptVaultToken(
    owner: android.app.Activity, location: String, folder: String,
    cancel: () -> Unit, accept: (String) -> Unit
) {
    owner.runOnUiThread {
        val secret = EditText(owner).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            hint = "私有云 Vault 令牌（cnv_...）"
            isSingleLine = true
            isSaveEnabled = false
            if (android.os.Build.VERSION.SDK_INT >= 26) importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        val scopeText = if (folder.isBlank()) "全库" else folder
        val dialog = AlertDialog.Builder(owner).setTitle("连接私有云 Vault")
            .setMessage("$location · $scopeText\n令牌由你自己的服务端签发，仅加密保存在本机 Keystore。")
            .setView(secret).setPositiveButton("验证并连接", null)
            .setNegativeButton("取消") { _, _ -> cancel() }
            .setOnCancelListener { cancel() }
            .create()
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        dialog.show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val value = secret.text.toString().trim()
            if (!Regex("cnv_[0-9a-f]{64}").matches(value)) {
                secret.error = "请输入服务端签发的 cnv_ 私有云令牌"
                return@setOnClickListener
            }
            secret.text.clear()
            dialog.dismiss()
            accept(value)
        }
    }
}

internal fun promptGitHubToken(
    owner: android.app.Activity, repo: String, branch: String, readOnly: Boolean,
    cancel: () -> Unit, accept: (String) -> Unit
) {
    val scope = if (readOnly) "read" else "write"
    val access = if (readOnly) "更新只需 Contents 读取权限。" else "编辑、新建、删除与批注同步需要 Contents 读写权限。"
    owner.runOnUiThread {
        val secret = EditText(owner).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            hint = "GitHub 精细授权令牌"
            isSingleLine = true
            isSaveEnabled = false
            if (android.os.Build.VERSION.SDK_INT >= 26) importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        val dialog = AlertDialog.Builder(owner).setTitle(if (readOnly) "连接 GitHub 更新" else "连接 GitHub")
            .setMessage("$repo · $branch\n仅授权此仓库。${access}令牌只在本机加密保存。")
            .setView(secret).setPositiveButton("验证并连接", null)
            .setNegativeButton("取消") { _, _ -> cancel() }
            .setOnCancelListener { cancel() }
            .setNeutralButton("创建令牌", null).create()
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        dialog.show()
        dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener {
            val target = repo.substringBefore('/')
            val url = "https://github.com/settings/personal-access-tokens/new?name=CircleNote&target_name=$target&contents=$scope"
            runCatching { owner.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
                .onFailure { secret.error = "请在浏览器打开 GitHub 设置创建令牌" }
        }
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            val value = secret.text.toString().trim()
            if (!Regex("github_pat_[A-Za-z0-9_]{20,240}").matches(value)) {
                secret.error = "请使用仅授权指定仓库的 fine-grained token"
                return@setOnClickListener
            }
            secret.text.clear()
            dialog.dismiss()
            accept(value)
        }
    }
}
