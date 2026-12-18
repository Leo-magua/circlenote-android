package com.circlenote.standalone

import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

@CapacitorPlugin(name = "CloudAsr")
class CloudAsrPlugin : Plugin() {
    private val worker = Executors.newSingleThreadExecutor()
    private val timer = Executors.newSingleThreadScheduledExecutor()
    private val store by lazy { CloudStore(context) }
    @Volatile private var active: HttpURLConnection? = null
    private val generation = java.util.concurrent.atomic.AtomicLong(0)

    @PluginMethod fun getSettings(call: PluginCall) {
        worker.execute { try { call.resolve(JSObject(store.public().toString())) } catch (_: Exception) { call.reject("云端设置无法读取，请重新保存设置") } }
    }
    @PluginMethod fun saveSettings(call: PluginCall) {
        worker.execute {
            try { call.resolve(JSObject(store.save(call.data).toString())) }
            catch (e: IllegalArgumentException) { call.reject(e.message ?: "配置格式无效") }
            catch (_: Exception) { call.reject("云端设置保存失败") }
        }
    }
    @PluginMethod fun clearCredentials(call: PluginCall) {
        worker.execute { try { call.resolve(JSObject(store.clear(call.getString("provider") ?: "").toString())) } catch (_: Exception) { call.reject("清除凭证失败") } }
    }
    @PluginMethod fun cancel(call: PluginCall) { generation.incrementAndGet(); active?.disconnect(); call.resolve() }

    @PluginMethod fun transcribe(call: PluginCall) {
        val provider = call.getString("provider") ?: ""
        val base64 = call.getString("audioBase64") ?: ""
        if (provider !in CloudProtocol.providers || base64.length !in 60..2_700_000) { call.reject("录音或服务配置无效"); return }
        val token = generation.get()
        worker.execute {
            var connection: HttpURLConnection? = null
            var timeout: java.util.concurrent.ScheduledFuture<*>? = null
            try {
                require(token == generation.get()) { "已取消云端识别" }
                val bytes = Base64.decode(base64, Base64.DEFAULT)
                require(bytes.size <= 2_000_000 && WavDecoder.decode(bytes).size in 1..960000) { "录音不能超过 60 秒" }
                val cfg = store.get(provider)
                val headers = CloudProtocol.headers(cfg)
                val body = CloudProtocol.body(cfg, Base64.encodeToString(bytes, Base64.NO_WRAP)).toString().toByteArray(Charsets.UTF_8)
                val started = System.nanoTime()
                require(token == generation.get()) { "已取消云端识别" }
                connection = URL(CloudProtocol.endpoint(cfg)).openConnection() as HttpURLConnection
                val conn = connection; active = conn
                conn.instanceFollowRedirects = false
                conn.requestMethod = "POST"; conn.connectTimeout = 10000; conn.readTimeout = 75000; conn.doOutput = true
                for ((name, value) in headers) conn.setRequestProperty(name, value)
                conn.setFixedLengthStreamingMode(body.size)
                timeout = timer.schedule({ conn.disconnect() }, 90, TimeUnit.SECONDS)
                require(token == generation.get()) { "已取消云端识别" }
                conn.outputStream.use { it.write(body) }
                when (val status = conn.responseCode) {
                    401, 403 -> throw IllegalArgumentException("云端鉴权失败，请检查凭证与服务权限")
                    429 -> throw IllegalArgumentException("云端请求受限，请检查额度或稍后再试")
                    in 300..399 -> throw IllegalArgumentException("服务发生重定向，未转发凭证")
                    !in 200..299 -> throw IllegalArgumentException("云端请求失败（HTTP $status），本地结果已保留")
                }
                val text = if (provider == "stepfun") conn.inputStream.reader(Charsets.UTF_8).use { CloudProtocol.parseStep(it) }
                else {
                    val buffer = java.io.ByteArrayOutputStream()
                    conn.inputStream.use { input ->
                        val chunk = ByteArray(8192)
                        while (true) { val n = input.read(chunk); if (n < 0) break; require(buffer.size() + n <= 1_000_000) { "云端响应过大" }; buffer.write(chunk, 0, n) }
                    }
                    CloudProtocol.parseVolc(conn.getHeaderField("X-Api-Status-Code"), buffer.toString("UTF-8"))
                }
                call.resolve(JSObject().put("text", text).put("provider", provider)
                    .put("model", if (provider == "stepfun") cfg.getString("model") else cfg.getString("resourceId"))
                    .put("hotwords", cfg.getString("hotwords")).put("elapsedMs", (System.nanoTime() - started) / 1_000_000.0))
            } catch (_: SocketTimeoutException) { call.reject("云端连接超时，本地结果已保留") }
            catch (e: IllegalArgumentException) { call.reject(e.message ?: "云端配置或响应无效") }
            catch (_: Exception) { call.reject("云端连接失败或已取消，本地结果已保留") }
            finally { timeout?.cancel(false); if (active === connection) active = null; connection?.disconnect() }
        }
    }
    override fun handleOnDestroy() {
        generation.incrementAndGet(); active?.disconnect(); worker.shutdownNow(); timer.shutdownNow(); super.handleOnDestroy()
    }
}
