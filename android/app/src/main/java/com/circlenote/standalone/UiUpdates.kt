package com.circlenote.standalone

import android.app.Activity
import android.content.Context
import android.content.Intent
import androidx.activity.result.ActivityResult
import com.getcapacitor.annotation.ActivityCallback
import java.util.zip.ZipInputStream
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.util.concurrent.Executors

/** State is scoped to the native APK. A trial is consumed before WebView starts. */
class UiUpdates(context: Context) {
    private val app = context.applicationContext
    @Suppress("DEPRECATION")
    private val shell = app.packageManager.getPackageInfo(app.packageName, 0).versionCode
    private val root = File(app.noBackupFilesDir, "ui-$shell")
    private val state = app.getSharedPreferences("ui-updates-$shell", Context.MODE_PRIVATE)
    private val updateToken = EncryptedGitHubToken(app, "-ui-updates")
    private val sourcePrefs = app.getSharedPreferences("ui-update-sources", Context.MODE_PRIVATE)
    init {
        // Keep a previously configured private mirror across native upgrades.
        if (!sourcePrefs.contains("initialized")) {
            val previous = app.getSharedPreferences("ui-updates-32", Context.MODE_PRIVATE)
            sourcePrefs.edit().putString("endpoint", previous.getString("endpoint", null))
                .putBoolean("initialized", true).apply()
        }
    }
    private val defaultEndpoint = app.getString(R.string.ui_update_endpoint).trimEnd('/')
    internal val native = AppUpdate(app, app.getString(R.string.app_update_feed).trimEnd('/'), shell)
    internal val eventsUrl get() = native.base + "/events/$shell"
    private val endpoint get() = sourcePrefs.getString("endpoint", null) ?: defaultEndpoint
    internal fun setEndpoint(value: String) {
        val base = value.trim().trimEnd('/')
        if (base.isNotEmpty()) {
            val uri = java.net.URI(base)
            require(uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.userInfo == null &&
                uri.query == null && uri.fragment == null && base.length <= 512)
        }
        check(sourcePrefs.edit().putString("endpoint", base.ifEmpty { null }).commit())
    }
    private val key by lazy {
        Base64.decode(app.resources.openRawResource(R.raw.ui_release_key).bounded(1024), Base64.DEFAULT)
    }
    private fun manifest(raw: ByteArray) = verifyRelease(raw, shell, key) { Base64.decode(it, Base64.DEFAULT) }
    fun directory(rev: Long) = File(root, "$rev/web")
    private fun current() = state.getLong("active", 0)
    private fun pending() = state.getLong("pending", 0)
    private fun valid(rev: Long): Boolean = rev > 0 && runCatching {
        val release = manifest(File(root, "$rev/signed.json").inputStream().bounded(MAX_MANIFEST))
        release.revision == rev && release.files.all { entry ->
            val file = File(directory(rev), entry.path)
            file.isFile && file.length() == entry.bytes.toLong() && matchesUiAsset(file.readBytes(), entry)
        }
    }.getOrDefault(false)

    fun launch(): Long = synchronized(lock) {
        val trial = pending()
        if (trial > 0 && state.edit().remove("pending").putLong("failed", trial).commit() && valid(trial)) {
            return@synchronized trial
        }
        val active = current()
        if (active == 0L || valid(active)) return@synchronized active
        state.edit().remove("active").putLong("failed", active).commit()
        0L
    }
    fun ready(rev: Long) = synchronized(lock) {
        if (rev > 0 && rev != current() && state.getLong("failed", 0) == rev) {
            check(state.edit().putLong("active", rev).remove("failed").commit())
        }
    }
    fun recover(rev: Long) = synchronized(lock) {
        val edit = state.edit().putLong("failed", rev)
        if (current() == rev) edit.remove("active")
        edit.commit()
    }
    private fun projectCredentials() = ProjectCatalog(app).sources()
        .filter { it.repo.equals(UI_REPO, true) }
        .map { ProjectStore(app, it) }.filter { it.connected }

    fun status(): JSObject = synchronized(lock) {
        val hasCredential = updateToken.connected || projectCredentials().isNotEmpty()
        JSObject().put("active", current()).put("pending", pending())
            .put("failed", state.getLong("failed", 0)).put("last", state.getLong("checked", 0))
            .put("fetched", state.getInt("fetched", 0)).put("size", state.getInt("size", 0))
            .put("total", state.getInt("total", 0)).put("configured", hasCredential || endpoint.isNotEmpty() || native.base.isNotEmpty()).put("endpoint", endpoint)
            .put("cloud", native.base.isNotEmpty()).put("apkError", native.unavailable)
            .put("apkName", native.available?.label ?: "").put("apkCode", native.available?.version ?: 0)
            .put("apkBytes", native.available?.bytes ?: 0)
            .put("githubRepo", UI_REPO).put("githubCredential", hasCredential).put("dedicated", updateToken.connected)
            .put("lastSource", state.getString("lastSource", ""))
            .put("githubNotice", if (hasCredential) state.getString("githubNotice", "") else "")
    }
    /** USB delivery uses the same signed package and never trusts the transport. */
    fun checkNow(localOnly: Boolean) {
        val inbox = app.getExternalFilesDir(null)?.let { File(it, "circlenote-ui.zip") }
        if (inbox != null && inbox.isFile) {
            val processing = File(inbox.parentFile, "ui-processing.zip")
            if (inbox.renameTo(processing)) {
                try { importPackage(processing.inputStream()) }
                finally { processing.delete() }
                return
            }
        }
        if (localOnly) return
        native.check(key)
        var failed: Exception? = null
        val sources = listOf(endpoint to "mirror", native.base to "cloud")
        for ((base, type) in sources) {
            if (base.isBlank()) continue
            try {
                val raw = downloadUpdate(base, "$shell/latest.json") { it.bounded(MAX_MANIFEST) }
                stageUpdate(raw) { hash ->
                    downloadUpdate(base, "$shell/$hash.bin") { it.bounded(MAX_UI_FILE + 65536) }
                }
                state.edit().putString("lastSource", type).remove("githubNotice").apply()
                return
            } catch (e: java.io.IOException) {
                failed = e
            }
        }
        // Network failures can fall back. Invalid signatures must surface to the user.
        val candidates = mutableListOf<(String) -> ByteArray>()
        if (UI_REPO.isBlank()) { failed?.let { throw it }; return }
        if (updateToken.connected) candidates.add { githubUi(shell, it, updateToken.token()) }
        else projectCredentials().forEach { store -> candidates.add { store.updateFile(shell, it) } }
        var notice = "请授权读取 $UI_REPO。"
        for (download in candidates) {
            try {
                stageGitHub(download)
                return
            } catch (e: GitHubUiError) {
                notice = githubError(e)
                if (e.code !in listOf(401, 403, 404)) break
            } catch (_: java.io.IOException) {
                notice = "无法连接 GitHub，请检查网络。"
                break
            } catch (_: java.security.GeneralSecurityException) {
                notice = "无法读取本机授权，请重新连接 GitHub 更新。"
                break
            }
        }
        state.edit().putString("githubNotice", notice).apply()
        if (candidates.isNotEmpty()) throw ProjectFailure(notice)
        failed?.let { throw it }
    }

    private fun stageGitHub(download: (String) -> ByteArray) {
        stageUpdate(download("latest.json")) { hash -> download("$hash.bin") }
        state.edit().putString("lastSource", "github").remove("githubNotice").apply()
    }

    internal fun connect(token: String) {
        stageGitHub { name -> githubUi(shell, name, token) }
        updateToken.remember(token)
    }
    internal fun forgetToken() {
        updateToken.clear()
        state.edit().remove("githubNotice").apply()
    }
    fun importPackage(stream: java.io.InputStream) {
        ZipInputStream(stream.buffered()).use { zip ->
            val files = mutableMapOf<String, ByteArray>()
            var budget = MAX_UI_TOTAL + MAX_MANIFEST + 65536
            while (true) {
                val item = zip.nextEntry ?: break
                val key = item.name
                require(files.size < 513 && !files.containsKey(key) &&
                    (key == "latest.json" || key.matches(Regex("[a-f0-9]{64}[.]bin"))))
                val limit = if (key == "latest.json") MAX_MANIFEST else MAX_UI_FILE + 65536
                val bytes = object : java.io.FilterInputStream(zip) {
                    override fun close() = Unit
                }.bounded(minOf(limit, budget))
                files[key] = bytes
                budget -= bytes.size
            }
            stageUpdate(files.getValue("latest.json")) { files.getValue("$it.bin") }
        }
    }
    private fun stageUpdate(raw: ByteArray, blob: (String) -> ByteArray) {
        val release = manifest(raw)
        val rev = release.revision
        val active = synchronized(lock) {
            if (rev <= state.getLong("highest", 0)) {
                state.edit().putLong("checked", System.currentTimeMillis()).apply()
                return
            }
            current()
        }
        root.mkdirs()
        val stage = File(root, "staging")
        stage.deleteRecursively()
        require(stage.mkdir()) { "无法准备更新" }
        try {
            val transfer = assembleUi(release, File(stage, "web"), { entry ->
                val file = File(directory(active), entry.path)
                if (active > 0 && file.isFile && file.length() == entry.bytes.toLong() && matchesUiAsset(file.readBytes(), entry)) file.readBytes()
                else runCatching { app.assets.open("public/" + entry.path).bounded(entry.bytes) }.getOrNull()
            }, blob)
            File(stage, "signed.json").writeBytes(raw)
            synchronized(lock) {
                val target = File(root, rev.toString())
                if (rev <= state.getLong("highest", 0)) return
                target.deleteRecursively()
                check(stage.renameTo(target))
                check(state.edit().putLong("pending", rev).putLong("highest", rev)
                    .putLong("checked", System.currentTimeMillis()).putInt("fetched", transfer.fetched)
                    .putInt("total", release.files.size).putInt("size", transfer.size).commit())
            }
        } finally { stage.deleteRecursively() }
    }
    internal fun prune() {
        val keep = synchronized(lock) { setOf(current(), pending(), state.getLong("failed", 0)) }
        root.listFiles().orEmpty().filter { it.name.toLongOrNull()?.let { v -> v !in keep } == true }
            .forEach { it.deleteRecursively() }
    }
    companion object {
        private val lock = Any()
        internal val worker = Executors.newSingleThreadExecutor()
    }
}

@CapacitorPlugin(name = "UiUpdates")
class UiUpdatesPlugin : Plugin() {
    private val host get() = activity as MainActivity
    private var events: UpdateEvents? = null
    private var foreground = false
    override fun handleOnResume() {
        foreground = true
        events?.start()
    }
    override fun handleOnPause() {
        foreground = false
        events?.stop()
    }
    override fun handleOnDestroy() {
        foreground = false
        events?.stop()
        events = null
    }
    @PluginMethod fun installApk(call: PluginCall) {
        val owner = host
        val version = call.getInt("version")?.toLong() ?: 0L
        val apk = owner.updates.native
        owner.runOnUiThread {
            if (!foreground || apk.available?.version != version) {
                call.reject("请重新检查版本。")
                return@runOnUiThread
            }
            if (android.os.Build.VERSION.SDK_INT >= 26 && !owner.packageManager.canRequestPackageInstalls()) {
                try {
                    owner.startActivity(Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        android.net.Uri.parse("package:" + owner.packageName)))
                    call.resolve(JSObject().put("permission", true))
                } catch (_: Exception) { call.reject("请在系统设置中允许 CircleNote 安装应用。") }
                return@runOnUiThread
            }
            UiUpdates.worker.execute {
                try {
                    val intent = apk.prepare(version)
                    owner.runOnUiThread {
                        if (!foreground || owner.isDestroyed || owner.isFinishing) {
                            call.reject("下载完成。请回到前台重新点击安装。")
                        } else try {
                            owner.startActivity(intent)
                            call.resolve(JSObject().put("permission", false))
                        } catch (_: Exception) { call.reject("无法打开系统安装器。") }
                    }
                } catch (_: Exception) { call.reject("安装包下载或校验失败，已保留当前版本。") }
            }
        }
    }
    @PluginMethod fun ready(call: PluginCall) {
        val owner = host
        owner.runOnUiThread {
            if (!owner.isDestroyed && !owner.isFinishing) {
                owner.interfaceReady()
                if (events == null) {
                    events = UpdateEvents(owner.updates.eventsUrl) { notifyListeners("releaseChanged", JSObject()) }
                }
                if (foreground) events?.start()
                UiUpdates.worker.execute { owner.updates.prune() }
            }
            call.resolve()
        }
    }
    @PluginMethod fun status(call: PluginCall) { call.resolve(host.updates.status()) }
    @PluginMethod fun connectGitHub(call: PluginCall) {
        if (UI_REPO.isBlank()) { call.reject("未配置 GitHub 更新仓库"); return }
        val updater = host.updates
        promptGitHubToken(activity, UI_REPO, UI_BRANCH, true, {
            call.resolve(updater.status().put("cancelled", true))
        }) { token ->
            UiUpdates.worker.execute {
                try { updater.connect(token); call.resolve(updater.status()) }
                catch (e: GitHubUiError) { call.reject(githubError(e)) }
                catch (_: Exception) { call.reject("GitHub 连接或签名验证失败，未更换授权。") }
            }
        }
    }
    @PluginMethod fun forgetGitHub(call: PluginCall) {
        val updater = host.updates
        UiUpdates.worker.execute {
            try { updater.forgetToken(); call.resolve(updater.status()) }
            catch (_: Exception) { call.reject("无法清除更新授权。") }
        }
    }
    @PluginMethod fun check(call: PluginCall) {
        val updater = host.updates
        UiUpdates.worker.execute {
            try { updater.checkNow(call.getBoolean("localOnly",false) == true); call.resolve(updater.status()) }
            catch (e: ProjectFailure) { call.reject(e.message) }
            catch (_: java.io.IOException) { call.reject("未能获取更新。请检查网络连接，稍后重试。") }
            catch (_: Exception) { call.reject("更新验证或保存失败，已保留当前界面。") }
        }
    }
    @PluginMethod fun setEndpoint(call: PluginCall) {
        val updater = host.updates
        UiUpdates.worker.execute {
            try { updater.setEndpoint(call.getString("base") ?: ""); call.resolve(updater.status()) }
            catch (_: Exception) { call.reject("请输入有效的 HTTPS 更新服务地址，不要填写账号或令牌。") }
        }
    }
    @PluginMethod fun importPackage(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType("application/zip")
        startActivityForResult(call, intent, "selected")
    }
    @ActivityCallback private fun selected(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val uri = result.data?.data
        val updater = host.updates
        if (result.resultCode != Activity.RESULT_OK || uri == null) {
            call.resolve(updater.status().put("cancelled", true)); return
        }
        UiUpdates.worker.execute {
            try {
                require(uri.scheme == "content")
                updater.importPackage(requireNotNull(context.contentResolver.openInputStream(uri)))
                call.resolve(updater.status())
            } catch (_: Exception) { call.reject("未能导入此包，请确认安装包版本、文件完整性和签名。") }
        }
    }
    @PluginMethod fun applyUpdate(call: PluginCall) {
        val owner = host
        owner.runOnUiThread {
            if (owner.updates.status().getLong("pending") <= 0) call.reject("没有待生效的更新。")
            else { call.resolve(); owner.recreate() }
        }
    }
}
