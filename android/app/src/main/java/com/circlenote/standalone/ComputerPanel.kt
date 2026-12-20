package com.circlenote.standalone

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.*
import android.content.pm.PackageManager
import android.os.*
import android.graphics.Typeface
import android.view.*
import android.widget.*
import java.io.File
import org.json.JSONObject

/** Kept in native UI. No JavaScript methods for grant, approval, credentials or trash. */
internal class ComputerPanel(private val ctx:Activity) {
    private val base=File(ctx.filesDir,"notebooks").canonicalFile
    private val store=DeviceStore(ctx)
    private val handler=Handler(Looper.getMainLooper())
    private val service=TrustedDeviceService
    private var dialog:AlertDialog?=null
    private lateinit var body:LinearLayout
    private val pad=(ctx.resources.displayMetrics.density*18).toInt()
    private fun toast(s:String) { Toast.makeText(ctx,s,Toast.LENGTH_LONG).show() }
    private fun page(title:String) {
        dialog?.dismiss()
        body=LinearLayout(ctx).apply { orientation=LinearLayout.VERTICAL; setPadding(pad,pad/2,pad,pad/2) }
        dialog=AlertDialog.Builder(ctx).setTitle(title).setView(ScrollView(ctx).apply { addView(body) })
            .setNegativeButton("关闭",null).create().also {
                it.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                it.setOnDismissListener { _ -> if (dialog===it) handler.removeCallbacksAndMessages(null) }
            }
    }
    private fun text(value:String,bold:Boolean=false)=TextView(ctx).apply {
        text=value
        textSize=if(bold) 17f else 14f
        if(bold) typeface=Typeface.DEFAULT_BOLD
        setPadding(0,pad/2,0,pad/3)
        body.addView(this)
    }
    private fun button(value:String,action:()->Unit)=Button(ctx).apply {
        text=value
        isAllCaps=false
        setOnClickListener { action() }
        body.addView(this)
    }
    private fun permission():Boolean {
        if (Build.VERSION.SDK_INT>=33 && ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED) {
            ctx.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS),7126)
            toast("请允许连接通知，再点一次。")
            return false
        }
        return true
    }
    fun show() {
        if(ctx.isFinishing || ctx.isDestroyed) return
        service.pairing?.let { code(it); return }
        page("已授权电脑")
        val entries=runCatching { store.all() }.getOrElse {
            text("无法解密已有授权，请先暂停连接。")
            button("全部暂停") { service.pause(ctx); dialog?.dismiss() }
            dialog?.show()
            return
        }
        val status=text("")
        if(entries.count { it.active() }<6) button("配对 Windows 电脑") { if(permission()) configure() }
        val reviews=mutableMapOf<String,Button>()
        val labels=mutableMapOf<String,TextView>()
        if(entries.isNotEmpty()) button(if(store.enabled && service.running()) "全部暂停" else "恢复连接") {
            if(store.enabled && service.running()) service.pause(ctx) else if(permission()) service.start(ctx)
            handler.postDelayed({show()},400)
        }
        for(g in entries) {
            labels[g.id]=text("",true)
            reviews[g.id]=button("审核删除申请") { service.pending(g.id)?.let { review(g,it) } }
            text(g.summary()+" · "+g.folders.size+" 个文件夹")
            button("管理 · "+g.label) {
                val details=g.folders.joinToString("\n")+"\n\n最近访问\n"+store.log(g.id).ifBlank { "暂无" }
                AlertDialog.Builder(ctx).setTitle(g.label+" · "+g.summary()).setMessage(details)
                    .setPositiveButton("撤销此设备") { _,_ -> service.revoke(ctx,g.id); show() }
                    .setNegativeButton("返回",null).show()
            }
        }
        button("恢复已删除笔记") { trash() }
        text("手机在线时可访问勾选目录里的已保存笔记。离线或系统结束服务时，打开应用可重连。暂停保留配对，撤销后需重新配对。已下载的副本仍留在电脑。")
        val current=dialog!!
        current.show()
        val tick=object:Runnable {
            override fun run() {
                if(dialog!==current || !current.isShowing) return
                status.text=service.message.ifBlank { if(entries.isEmpty()) "首次配对时选择文件夹和权限。" else if(service.running()) "电脑连接已开启" else "连接已暂停或授权已到期" }
                for(g in entries) {
                    labels[g.id]?.text=g.label+" · "+when {
                        !g.active()->"已到期"
                        service.online(g.id)->"通路在线"
                        service.running()->"正在连接"
                        else->"未连接"
                    }
                    reviews[g.id]?.visibility=if(service.pending(g.id)!=null) View.VISIBLE else View.GONE
                }
                handler.postDelayed(this,850)
            }
        }
        tick.run()
    }
    private fun configure() {
        page("配对 Windows 电脑")
        val label=EditText(ctx).apply {
            hint="设备名称"
            val names=store.all().map { it.label }
            setText(generateSequence(1) { it+1 }.map { if(it==1) "Windows" else "Windows $it" }.first { it !in names })
            setSingleLine()
            body.addView(this)
        }
        val write=CheckBox(ctx).apply { text="允许新建和修改，删除需手机确认"; body.addView(this) }
        text("不勾选为只读。修改会保留历史版本。")
        val period=Spinner(ctx).apply {
            adapter=ArrayAdapter(ctx,android.R.layout.simple_spinner_dropdown_item,listOf("有效期 7 天","有效期 30 天","长期有效，直到撤销"))
            setSelection(1)
            body.addView(this)
        }
        text("选择文件夹",true)
        text("只包含直接存放在此处的 HTML、Markdown、TXT，单篇最多 1 MB。下级目录需另选。")
        val checks=DeviceFolders.choices(base).mapValues { (key,name) ->
            CheckBox(ctx).apply { text=name; isChecked=key==DeviceFolders.PROJECTS; body.addView(this) }
        }
        button("生成一次性配对码") {
            val folders=checks.filterValues { it.isChecked }.keys.toSet()
            val name=label.text.toString().trim()
            if(!DeviceFolders.safe(name) || name.length>32 || store.all().any { it.label==name }) {
                toast("请使用未占用的设备名称，最多 32 个字符"); return@button
            }
            if(folders.isEmpty() || folders.sumOf { it.toByteArray().size }>16000) {
                toast("请选择文件夹，范围过大时请分开授权"); return@button
            }
            val days=listOf(7,30,0)[period.selectedItemPosition]
            val expires=if(days==0) 0L else System.currentTimeMillis()+days*86400000L
            val pair=TrustedDeviceService.Pairing(DeviceGrant(name,folders,write.isChecked,expires))
            service.start(ctx,pair)
            if(service.pairing===pair) code(pair) else toast(service.message)
        }
        button("返回") { show() }
        dialog?.show()
    }
    private fun code(p:TrustedDeviceService.Pairing) {
        page("一次性配对")
        text(p.grant.label+" · "+p.grant.summary(),true)
        text("在自己的 Windows 电脑上打开 Start.cmd，输入下方配对码。首台输入成功的电脑将获得授权。请勿发到聊天或交给 Agent。")
        val status=text("")
        val value=p.code.chunked(9).joinToString("-")
        val display=text("",true).apply { typeface=Typeface.MONOSPACE }
        val copy=button("复制配对码") {
            if(!service.online(p.grant.id) || service.pairing!==p) return@button
            val clip=ClipData.newPlainText("CircleNote",value)
            if(Build.VERSION.SDK_INT>=33) clip.description.extras=PersistableBundle().apply {
                putBoolean(ClipDescription.EXTRA_IS_SENSITIVE,true)
            }
            ctx.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
        }
        button("取消配对") { if(service.pairing===p) service.cancelPair(); show() }
        val current=dialog!!
        current.setOnDismissListener { if(service.pairing===p) service.cancelPair() }
        current.show()
        val tick=object:Runnable {
            override fun run() {
                if(dialog!==current || !current.isShowing) return
                val left=(p.until-SystemClock.elapsedRealtime())/1000
                if(left<=0 || service.pairing!==p) {
                    if(service.pairing===p) service.cancelPair()
                    toast(if(store.all().any { it.id==p.grant.id }) "配对成功" else "配对已结束")
                    show()
                    return
                }
                val ready=service.online(p.grant.id)
                status.text=if(ready) "剩余 $left 秒 · 仅一次有效" else "连接中，请检查网络 · $left 秒"
                display.text=if(ready) value else ""
                copy.isEnabled=ready
                handler.postDelayed(this,650)
            }
        }
        tick.run()
    }
    private fun review(g:DeviceGrant,item:DeviceExchange.Removal) {
        fun decide(accept:Boolean) {
            val result=service.decide(g.id,item,accept)
            toast(when(result) {
                "deleted" -> "已移入回收站，可从已授权电脑页面恢复"
                "rejected" -> "已拒绝"
                "version_changed" -> "笔记已修改，未删除"
                else -> "未执行删除，请刷新后重试"
            })
        }
        AlertDialog.Builder(ctx).setTitle("确认删除笔记").setMessage(g.label+" 请求删除\n\n"+item.path+
            "\n\n确认后正文和版本记录一起移入手机回收站。").setPositiveButton("移入回收站") { _,_ -> decide(true) }
            .setNegativeButton("拒绝") { _,_ -> decide(false) }.setNeutralButton("稍后",null).show()
    }
    private fun trash() {
        page("恢复已删除笔记")
        var count=0
        for(book in base.listFiles().orEmpty()) {
            if(!book.name.matches(Regex("CircleNote|import_[a-f0-9]{8}")) || book.canonicalFile!=book.absoluteFile) continue
            val dir=File(book,".circlenote-trash")
            for(item in dir.listFiles().orEmpty().sortedByDescending { it.lastModified() }) {
                val path=runCatching { JSONObject(File(item,"receipt.json").readText()).getString("path") }.getOrNull() ?: continue
                count++
                val whenDeleted=android.text.format.DateFormat.format("yyyy-MM-dd HH:mm",item.lastModified())
                button("恢复 · "+book.name+"/"+path+"\n"+whenDeleted) {
                    runCatching { NotebookFiles(book).restore(item.name) }.onSuccess {
                        toast("已恢复正文和历史版本，返回目录刷新即可查看"); trash()
                    }.onFailure { toast("无法恢复，请检查是否已有同名笔记。备份仍保留。") }
                }
            }
        }
        if(count==0) text("暂无可恢复的笔记")
        button("返回") { show() }
        dialog?.show()
    }
}
