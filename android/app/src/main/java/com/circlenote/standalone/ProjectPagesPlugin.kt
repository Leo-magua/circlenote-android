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
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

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
            catch (_: Exception) { call.reject("无法读取 GitHub 目录，请检查仓库、路径和网络。") }
        }
    }
    override fun handleOnDestroy() { worker.shutdown(); documents.shutdown(); sync.shutdownNow(); super.handleOnDestroy() }

    @PluginMethod fun directories(call: PluginCall) = run(call, call.getBoolean("refresh") == true) {
        val dirs = JSONArray()
        for (source in catalog.sources()) {
            val store = ProjectStore(context, source)
            val item = source.json().put("connected", store.connected)
            if (store.connected && call.getBoolean("refresh") == true) {
                try { store.refreshIndex() }
                catch (e: ProjectFailure) { item.put("error", e.message) }
                catch (_: Exception) { item.put("error", "目录同步失败，已保留上次列表。") }
            }
            val files = JSONArray()
            for (name in store.files()) {
                files.put(JSONObject().put("name", name).put("draft", store.hasDraft(name))
                    .put("cached", store.available(name)))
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
        var page = store.cached(name)
        var status = "离线副本 · 请在设置中连接 GitHub"
        if (store.connected) {
            try {
                val fresh = store.cloud().read(name)
                store.cache(fresh)
                page = fresh
                status = "GitHub"
            } catch (e: Exception) {
                status = (e as? ProjectFailure)?.message ?: "同步失败，请检查网络后刷新"
                if (page != null) status = "离线副本 · $status"
            }
        }
        val draft = store.reconcile(name, page?.sha)
        if (page == null && draft == null) throw ProjectFailure(status)
        val result = JSObject().put("html", page?.html.orEmpty()).put("sha", page?.sha.orEmpty())
            .put("status", status).put("connected", store.connected)
        if (draft != null) result.put("draft", JSONObject().put("html", draft.html).put("base", draft.base))
        call.resolve(result)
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
        }
        call.resolve()
    }

    @PluginMethod fun publish(call: PluginCall) = run(call) {
        val (store, name) = target(call)
        val source = store.source
        val draft = store.draft(name) ?: throw ProjectFailure("草稿不存在，请重新核对。")
        if (!store.connected) throw ProjectFailure("草稿已保留，请前往设置 → GitHub 目录连接仓库。")
        if (draft.html != call.getString("html") || draft.base != call.getString("base"))
            throw ProjectFailure("草稿已变化，请重新打开文件。")
        val candidate = ProjectFile(name, draft.html)
        val owner = activity
        owner.runOnUiThread {
            if (owner.isDestroyed || owner.isFinishing) { call.reject("已取消提交"); return@runOnUiThread }
            AlertDialog.Builder(owner).setTitle("保存到 GitHub？")
                .setMessage("${source.repo} · ${source.branch}\n${source.prefix}$name\n基于 ${draft.base.take(7)} 提交这份 HTML。批注留在本机。")
                .setNegativeButton("保留草稿") { _, _ -> call.resolve(JSObject().put("cancelled", true)) }
                .setOnCancelListener { call.resolve(JSObject().put("cancelled", true)) }
                .setPositiveButton("确认更新") { _, _ ->
                    run(call, file = true) {
                        catalog.get(source.id)
                        if (!store.connected || store.draft(name) != draft)
                            throw ProjectFailure("连接或草稿已变化，未提交。")
                        val saved = try { store.cloud().update(candidate, draft.base) }
                        catch (_: java.io.IOException) { throw ProjectFailure("网络中断，尚未确认提交。请刷新核对，草稿已保留。") }
                        store.cache(saved)
                        run(call) {
                            if (store.draft(name) == draft) store.discard(name)
                            call.resolve(JSObject().put("sha", saved.sha))
                        }
                    }
                }.show()
        }
    }

    @PluginMethod fun save(call: PluginCall) = run(call) {
        val source = try { ProjectSource.parse(call.data) }
            catch (_: Exception) { throw ProjectFailure("请填写仓库所有者/仓库名、分支和有效路径。") }
        val sources = catalog.sources()
        val old = sources.find { it.repo.equals(source.repo, ignoreCase = true) }
        if (old != null && old.id != call.getString("id")) throw ProjectFailure("此仓库已有目录，请编辑原目录。")
        if (old != null && old.id != source.id) ProjectStore(context, old).clear()
        catalog.save(if (old == null) sources + source else sources.map { if (it == old) source else it })
        call.resolve()
    }

    @PluginMethod fun disconnect(call: PluginCall) = run(call) {
        val source = catalog.get(call.getString("id"))
        ProjectStore(context, source).clear()
        if (call.getBoolean("remove") == true) catalog.save(catalog.sources().filterNot { it.id == source.id })
        call.resolve()
    }

    // Keep the token in a secure native input. The UI receives directory metadata only.
    @PluginMethod fun connect(call: PluginCall) {
        val source = runCatching { catalog.get(call.getString("id")) }.getOrNull()
            ?: return call.reject("请先保存目录。")
        promptGitHubToken(activity, source.repo, source.branch, false, { call.resolve() }) { value ->
            run(call, online = true) {
                val store = ProjectStore(context, catalog.get(source.id))
                store.refreshIndex(store.cloud(value))
                catalog.get(source.id)
                store.remember(value)
                call.resolve()
            }
        }
    }
}

internal fun promptGitHubToken(
    owner: android.app.Activity, repo: String, branch: String, readOnly: Boolean,
    cancel: () -> Unit, accept: (String) -> Unit
) {
    val scope = if (readOnly) "read" else "write"
    val access = if (readOnly) "更新只需 Contents 读取权限。" else "编辑需要 Contents 读写权限。"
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
