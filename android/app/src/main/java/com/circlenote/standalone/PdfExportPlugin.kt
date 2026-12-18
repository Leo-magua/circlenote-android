package com.circlenote.standalone

import android.content.Context
import android.os.Bundle
import android.os.CancellationSignal
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.ByteArrayInputStream

/** Dedicated inert renderer. System print UI owns PDF destination and cancellation. */
@CapacitorPlugin(name = "PdfExport")
class PdfExportPlugin : Plugin() {
    private var renderer: WebView? = null
    private var pending: PluginCall? = null
    private val handler = Handler(Looper.getMainLooper())
    private var timeout: Runnable? = null

    private fun release() {
        timeout?.let { handler.removeCallbacks(it) }; timeout = null
        renderer?.stopLoading(); renderer?.destroy(); renderer = null; pending = null
    }

    @PluginMethod fun print(call: PluginCall) {
        val html = call.getString("html") ?: ""
        if (html.isBlank() || html.toByteArray(Charsets.UTF_8).size > 24 * 1024 * 1024) {
            call.reject("PDF 内容为空或超过 24 MB"); return
        }
        val name = (call.getString("name") ?: "笔记-批注.pdf")
            .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "-").take(140)
        activity.runOnUiThread {
            if (renderer != null) { call.reject("已有 PDF 打印任务，请先完成或取消"); return@runOnUiThread }
            pending = call
            try {
                val web = WebView(activity); renderer = web
                web.settings.apply {
                    javaScriptEnabled = false
                    allowFileAccess = false
                    allowContentAccess = false
                    blockNetworkLoads = true
                    builtInZoomControls = false
                    defaultTextEncodingName = "UTF-8"
                }
                var started = false
                web.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
                    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                        // Images are embedded before crossing the bridge. Never send note URLs/credentials.
                        return if (request.url.scheme in setOf("data", "about")) null
                        else WebResourceResponse("text/plain", "UTF-8", ByteArrayInputStream(ByteArray(0)))
                    }
                    override fun onPageFinished(view: WebView, url: String) {
                        if (started || renderer !== view) return
                        started = true
                        timeout?.let { handler.removeCallbacks(it) }; timeout = null
                        try {
                            val delegate = view.createPrintDocumentAdapter(name)
                            val adapter = object : PrintDocumentAdapter() {
                                override fun onStart() = delegate.onStart()
                                override fun onLayout(old: PrintAttributes?, new: PrintAttributes, cancel: CancellationSignal, result: LayoutResultCallback, extras: Bundle?) = delegate.onLayout(old, new, cancel, result, extras)
                                override fun onWrite(pages: Array<out PageRange>, dest: ParcelFileDescriptor, cancel: CancellationSignal, result: WriteResultCallback) = delegate.onWrite(pages, dest, cancel, result)
                                override fun onFinish() { try { delegate.onFinish() } finally { release() } }
                            }
                            val manager = activity.getSystemService(Context.PRINT_SERVICE) as? PrintManager
                                ?: throw IllegalStateException("系统打印服务不可用")
                            manager.print(name, adapter, PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).setColorMode(PrintAttributes.COLOR_MODE_COLOR).build())
                            pending?.resolve(JSObject().put("opened", true)); pending = null
                        } catch (e: Exception) { pending?.reject("无法打开系统 PDF 打印界面", e); release() }
                    }
                }
                timeout = Runnable { pending?.reject("PDF 排版超时，请重试"); release() }.also { handler.postDelayed(it, 30000) }
                web.loadDataWithBaseURL("https://pdf.invalid/", html, "text/html", "UTF-8", null)
            } catch (e: Exception) { pending?.reject("无法准备 PDF", e); release() }
        }
    }

    override fun handleOnDestroy() { activity.runOnUiThread { pending?.reject("页面已关闭，PDF 导出取消"); release() }; super.handleOnDestroy() }
}
