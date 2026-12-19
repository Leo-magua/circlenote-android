package com.circlenote.standalone

import android.Manifest
import android.app.AlertDialog
import android.content.*
import android.graphics.Color
import android.graphics.Typeface
import android.os.*
import android.text.InputType
import android.view.*
import android.widget.*
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import java.io.File

/** The WebView can request the dialog, but cannot authorize, read the code or select remote tools. */
@CapacitorPlugin(name = "PhoneBridge")
class PhoneBridgePlugin : Plugin() {
    private var dialog: AlertDialog? = null
    private val ui = Handler(Looper.getMainLooper())

    @PluginMethod
    fun show(call: PluginCall) {
        val book = call.getString("projectId")
        val path = call.getString("path")
        activity.runOnUiThread {
            try {
                val note = if (book != null && path != null) {
                    PhoneNote(File(context.filesDir, "notebooks"), book, path).also { it.validate() }
                } else null
                if (dialog?.isShowing != true) panel(note)
                call.resolve()
            } catch (_: Exception) {
                call.reject("无法打开本地笔记，请重新进入。")
            }
        }
    }

    private fun panel(selected: PhoneNote?) {
        val ctx = activity
        if (ctx.isFinishing || ctx.isDestroyed) return
        val prefs = ctx.getSharedPreferences("phone-bridge", Context.MODE_PRIVATE)
        val base = prefs.getString("base", ctx.getString(R.string.phone_relay)).orEmpty()
        val green = Color.rgb(20, 98, 80)
        val root = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.rgb(249, 250, 246))
        }
        fun dp(n: Int) = (n * ctx.resources.displayMetrics.density).toInt()
        root.setPadding(dp(21), dp(22), dp(21), dp(16))
        fun add(v: View, gap: Int = 10) {
            root.addView(v, LinearLayout.LayoutParams(-1,-2).apply { topMargin = dp(gap) })
        }
        fun text(s: String, size: Float = 15f, bold: Boolean = false): TextView {
            val v = TextView(ctx).apply {
                text = s
                textSize = size
                setTextColor(if (bold) green else Color.rgb(49, 65, 62))
                if (bold) typeface = Typeface.DEFAULT_BOLD
                setLineSpacing(dp(3).toFloat(), 1f)
            }
            add(v)
            return v
        }
        fun button(s: String, primary: Boolean = false, action: () -> Unit): Button {
            val b = Button(ctx).apply {
                text = s
                isAllCaps = false
                minHeight = dp(48)
                setTextColor(if (primary) Color.WHITE else green)
                backgroundTintList = android.content.res.ColorStateList.valueOf(
                    if (primary) green else Color.rgb(226, 239, 232))
                setOnClickListener { action() }
            }
            add(b, 6)
            return b
        }
        val d = AlertDialog.Builder(ctx).setView(ScrollView(ctx).apply { addView(root) }).create()
        dialog = d
        d.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        d.setOnDismissListener { if (dialog === d) dialog = null }
        text("Mac Agent · 只读访问", 21f, true)
        val grant = PhoneBridgeService.current
        if (grant == null) {
            if (PhoneBridgeService.reason.isNotEmpty()) text(PhoneBridgeService.reason, 14f)
            if (selected != null) {
                text(selected.book + " / " + selected.path, 16f, true)
                text("仅授权这一篇。持码且已配置的 Mac 可读取已保存的当前正文和后续修改、搜索、统计、提取待办。不会发送草稿、独立批注、聊天或其他笔记。", 14f)
                text("手机和 Mac 加密通信，中转只转发密文。断开后不能收回已读内容。", 14f)
            } else text("从手机本地笔记的「更多操作」选择「连接 Mac Agent」，按篇授权。")
            text("HTTPS 中转地址", 13f, true)
            val address = EditText(ctx).apply {
                setText(base)
                hint = "https://…/circlenote-bridge/v1/"
                textSize = 14f
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                setTextColor(Color.DKGRAY)
                setHintTextColor(Color.GRAY)
                setSingleLine(true)
                setSelection(0)
            }
            add(address, 2)
            val hint = text("", 13f)
            hint.visibility = View.GONE
            fun error(message: String) {
                hint.text = message
                hint.visibility = View.VISIBLE
                hint.setTextColor(Color.rgb(150, 53, 32))
            }
            fun submit(minutes: Int) {
                val raw = address.text.toString().trim().trimEnd('/') + "/"
                val url = raw.toHttpUrlOrNull()
                if (url == null || !url.isHttps || url.username.isNotEmpty() || url.password.isNotEmpty() ||
                    url.query != null || url.fragment != null || !url.encodedPath.endsWith("/circlenote-bridge/v1/")) {
                    error("请填写以 /circlenote-bridge/v1/ 结尾的 HTTPS 地址。")
                    return
                }
                prefs.edit().putString("base", url.toString()).apply()
                if (selected == null) { d.dismiss(); return }
                if (Build.VERSION.SDK_INT >= 33 &&
                    ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                    ctx.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7125)
                    error("请允许通知，以便从通知栏断开。授权通知后再点一次连接。")
                    return
                }
                if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) {
                    error("请在系统设置中开启 CircleNote 通知，方便随时断开。")
                    return
                }
                try {
                    PhoneBridgeService.start(ctx, selected, minutes, requireNotNull(url.resolve("phone")))
                    d.dismiss()
                    panel(selected)
                } catch (_: Exception) { error("笔记已变更或已有连接，请重新打开。") }
            }
            if (selected == null) button("保存地址", true) { submit(0) }
            else {
                button("只读连接 15 分钟", true) { submit(15) }
                button("只读连接 1 小时") { submit(60) }
            }
        } else {
            text(grant.note.book + " / " + grant.note.path, 16f, true)
            if (selected != null && selected.file != grant.note.file)
                text("仍在共享上面这篇笔记。要更换笔记，请先断开。", 14f)
            val state = text("", 15f, true)
            val code = grant.crypto.code.chunked(9).joinToString("-")
            val shown = text(code, 17f, true).apply { typeface = Typeface.MONOSPACE }
            val stats = text("", 14f)
            val copy = button("复制临时连接码", true) {
                if (!grant.valid() || grant !== PhoneBridgeService.current) return@button
                val clip = ClipData.newPlainText("CircleNote", code)
                if (Build.VERSION.SDK_INT >= 33) clip.description.extras = PersistableBundle().apply {
                    putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)
                }
                ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                Toast.makeText(ctx, "请仅交给自己的 Mac", Toast.LENGTH_SHORT).show()
            }
            text("仅限本次授权，请勿公开连接码。关闭此面板后可从设置或通知栏管理连接。", 13f)
            val stop = button("断开并撤销授权") {
                PhoneBridgeService.stop(grant)
                d.dismiss()
                panel(selected)
            }
            val tick = object : Runnable {
                override fun run() {
                    if (dialog !== d || !d.isShowing) return
                    val active = grant.valid() && PhoneBridgeService.current === grant
                    val left = maxOf(0, (grant.until - SystemClock.elapsedRealtime() + 999) / 1000)
                    state.text = if (active) grant.status + " · " + left / 60 + " 分 " + left % 60 + " 秒" else "授权已结束"
                    stats.text = "已调用 " + grant.calls + " 次" + if (grant.last.isBlank()) "" else " · 最近一次 " + grant.last
                    shown.visibility = if (active && grant.online) View.VISIBLE else View.GONE
                    copy.visibility = shown.visibility
                    stop.isEnabled = active
                    if (active) ui.postDelayed(this, 700)
                }
            }
            d.setOnShowListener { tick.run() }
        }
        button("关闭面板") { d.dismiss() }
        d.show()
    }
    override fun handleOnDestroy() {
        ui.removeCallbacksAndMessages(null)
        ui.post { dialog?.dismiss() }
        super.handleOnDestroy()
    }
}
