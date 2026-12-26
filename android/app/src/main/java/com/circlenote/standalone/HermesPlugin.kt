package com.circlenote.standalone

import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@CapacitorPlugin(name = "EmbeddedHermes")
class HermesPlugin : Plugin() {
    private val worker = Executors.newSingleThreadExecutor()
    private val control = Executors.newSingleThreadExecutor()
    private val prewarm = Executors.newSingleThreadScheduledExecutor()
    private val jobs = ConcurrentHashMap<String, JSONObject>()
    private val streams = ConcurrentHashMap<String, String>()
    @Volatile private var activeId: String? = null
    @Volatile private var ready = false
    private var lastPersist = 0L
    private lateinit var store: HermesStore
    private lateinit var stateFile: File
    override fun load() {
        store = HermesStore(context)
        stateFile = File(context.filesDir, "hermes-jobs-v1.json")
        try {
            val saved = JSONObject(stateFile.takeIf { it.length() <= 2400000 }?.readText() ?: "{}")
            for (id in saved.keys()) {
                val value = saved.getJSONObject(id)
                if (value.optString("state") == "running") value.put("state", "error").put("error", "应用已重启，已有回复保留；请重试")
                jobs[id] = value
            }
        } catch (_: Exception) { /* Malformed cache must not prevent local notes opening. */ }
        // Warm Chaquopy Python + Hermes imports after initial UI render so first chat turn avoids cold-start lag.
        prewarm.schedule({
            if (!ready && activeId == null) {
                try {
                    worker.execute {
                        if (!ready && activeId == null) {
                            try {
                                if (store.get().optString("apiKey").isNotBlank()) runtime()
                            } catch (_: Exception) { /* Best-effort warmup; surface real errors on explicit requests. */ }
                        }
                    }
                } catch (_: Exception) { /* Executor already shut down. */ }
            }
        }, 1200, TimeUnit.MILLISECONDS)
    }
    @Synchronized private fun runtime(): com.chaquo.python.PyObject {
        if (!Python.isStarted()) Python.start(AndroidPlatform(context))
        val module = Python.getInstance().getModule("circlenote_hermes")
        if (!ready) {
            module.callAttr("initialize", File(context.filesDir, "hermes-profile").absolutePath)
            ready = true
        }
        return module
    }
    @Synchronized private fun persist() {
        while (jobs.size > 10) {
            val oldest = jobs.entries.filter { it.key != activeId }.minByOrNull { it.value.optLong("created") } ?: break
            jobs.remove(oldest.key)
        }
        val data = JSONObject()
        jobs.forEach { (id, value) ->
            val copy = JSONObject(value.toString())
            if ((copy.optJSONObject("revision")?.optString("content")?.length ?: 0) > 80000) copy.remove("revision")
            data.put(id, copy)
        }
        val temp = File(context.filesDir, "hermes-jobs-v1.next")
        temp.writeText(data.toString()); if (!temp.renameTo(stateFile)) throw IllegalStateException("回复缓存保存失败")
    }
    @Synchronized private fun publish(id: String, state: String? = null, text: String? = null, error: String? = null, tool: Boolean = false, status: String? = null) {
        val job = jobs[id] ?: return
        if (job.optString("state") != "running") return
        if (text != null) {
            job.put("text", text.take(60000))
            if (text.isNotEmpty()) job.remove("status")
        }
        if (status != null) {
            if (status.isEmpty()) job.remove("status") else job.put("status", status.take(120))
        }
        if (state != null) {
            job.put("state", state)
            if (state != "running") job.remove("status")
        }
        if (error != null) job.put("error", error)
        if (tool) job.put("toolCalls", job.optInt("toolCalls") + 1)
        job.put("version", job.optInt("version") + 1)
        try { val now = System.currentTimeMillis(); if (state != null || now-lastPersist > 350) { persist(); lastPersist = now } } catch (_: Exception) { job.put("cacheError", true) }
        streams.forEach { (stream, target) -> if (target == id) notifyListeners("snapshot", JSObject().put("streamId", stream).put("snapshot", JSONObject(job.toString()))) }
    }
    /** Public callback surface consumed by Chaquopy. Text never includes credentials. */
    class EventSink(private val plugin: HermesPlugin, private val jobId: String) {
        private val output = StringBuilder()
        fun isCancelled(): Boolean = plugin.jobs[jobId]?.optString("state") != "running"
        fun onDelta(text: String) { if (output.length < 60000) { output.append(text.take(60000-output.length)); plugin.publish(jobId, text=output.toString()) } }
        fun onTool() { plugin.publish(jobId, tool=true) }
        fun onStatus(status: String) { if (output.length == 0) plugin.publish(jobId, status=status) }
        fun createNote(path: String, content: String): String = synchronized(plugin) {
            if (isCancelled()) return@synchronized JSONObject().put("error", "请求已停止，未创建文件").toString()
            try {
                val result = NotebookFiles(File(plugin.context.filesDir, "notebooks/CircleNote")).create(path, content)
                result.put("projectId", "CircleNote")
                val job = plugin.jobs[jobId]!!
                val created = job.optJSONArray("createdNotes") ?: org.json.JSONArray()
                created.put(JSONObject(result.toString())); job.put("createdNotes", created)
                plugin.publish(jobId)
                result.toString()
            } catch (e: Exception) { JSONObject().put("error", e.message ?: "创建笔记失败").toString() }
        }
    }
    @PluginMethod fun getSettings(call: PluginCall) { control.execute { try { call.resolve(JSObject(store.public().toString())) } catch (_: Exception) { call.reject("读取 Hermes 配置失败") } } }
    @PluginMethod fun saveSettings(call: PluginCall) { control.execute { try { call.resolve(JSObject(store.save(call.data).toString())) } catch (e: IllegalArgumentException) { call.reject(e.message ?: "模型配置无效") } catch (_: Exception) { call.reject("保存 Hermes 配置失败") } } }
    @PluginMethod fun clearCredentials(call: PluginCall) { control.execute { try { call.resolve(JSObject(store.clear(call.getString("provider")).toString())) } catch (_: Exception) { call.reject("清除凭证失败") } } }
    @PluginMethod fun verifyRuntime(call: PluginCall) { worker.execute { try { runtime(); call.resolve(JSObject().put("ready", true).put("engine", "Hermes Agent 0.20.5").put("python", "3.13")) } catch (_: Exception) { call.reject("内置 Hermes 初始化失败；当前没有调用模型，请反馈应用版本与设备型号") } } }
    @PluginMethod fun status(call: PluginCall) { call.resolve(JSObject().put("providers", org.json.JSONArray().put(JSONObject().put("id", "hermes").put("available", true)).put(JSONObject().put("id", "codex").put("available", false)))) }
    @Synchronized @PluginMethod fun create(call: PluginCall) {
        try {
            require(activeId == null) { "Hermes 正在处理另一条请求，请等待或停止" }
            val body = HermesConfig.validateBody(call.getObject("body") ?: throw IllegalArgumentException("请求内容为空"))
            val cfg = store.get(); require(cfg.optString("apiKey").isNotBlank()) { "请先到设置 → 内置 Hermes 填写模型 API Key" }
            val id = UUID.randomUUID().toString().replace("-", "")
            val initialStatus = if (ready) "正在思考…" else "正在启动 Hermes 引擎…"
            val job = JSONObject().put("id", id).put("state", "running").put("text", "").put("status", initialStatus).put("created", System.currentTimeMillis()).put("version", 0).put("toolCalls", 0)
            jobs[id] = job; activeId = id; persist()
            worker.execute {
                try {
                    if (job.optString("state") != "running") return@execute
                    val module = runtime()
                    if (job.optString("state") != "running") return@execute
                    val result = JSONObject(module.callAttr("run", cfg.toString(), body.toString(), EventSink(this, id)).toString())
                    if(result.has("revision")&&job.optString("state")=="running")job.put("revision",result.getJSONObject("revision"))
                    publish(id, state=result.getString("state"), text=result.optString("text"))
                } catch (_: Exception) {
                    publish(id, state="error", error="Hermes 运行失败。请检查模型 Key、模型权限和网络；已收到的内容保留。")
                } finally { synchronized(this) { if (activeId == id) activeId = null } }
            }
            call.resolve(JSObject().put("id", id))
        } catch (e: IllegalArgumentException) { call.reject(e.message ?: "Hermes 请求无效") }
        catch (_: Exception) { activeId = null; call.reject("创建 Hermes 请求失败，本地内容保留") }
    }
    @PluginMethod fun cancel(call: PluginCall) {
        val id = call.getString("jobId") ?: ""
        publish(id, state="cancelled", error="已停止，已收到的内容保留")
        if (activeId == id && ready) control.execute { try { runtime().callAttr("cancel") } catch (_: Exception) {} }
        call.resolve()
    }
    @Synchronized @PluginMethod fun start(call: PluginCall) {
        val id = call.getString("jobId") ?: ""; val stream = call.getString("streamId") ?: ""
        val job = jobs[id]
        if (job == null || !Regex("[a-f0-9]{32}").matches(stream)) { call.reject("请求记录不可用，请重试"); return }
        streams[stream] = id
        notifyListeners("snapshot", JSObject().put("streamId", stream).put("snapshot", JSONObject(job.toString())))
        call.resolve()
    }
    @PluginMethod fun stopStream(call: PluginCall) { streams.remove(call.getString("streamId") ?: ""); call.resolve() }
    override fun handleOnDestroy() {
        activeId?.let { publish(it, state="cancelled", error="页面已关闭，已收到的内容保留") }
        if (ready) control.execute { try { runtime().callAttr("cancel") } catch (_: Exception) {} }
        prewarm.shutdownNow(); worker.shutdown(); control.shutdown(); streams.clear(); super.handleOnDestroy()
    }
}
