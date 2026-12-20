package com.circlenote.standalone

import android.app.*
import android.content.*
import android.os.*
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit

class TrustedDeviceService : Service() {
    internal class Pairing(val grant:DeviceGrant) {
        val code=PhoneProtocol().code
        val until=SystemClock.elapsedRealtime()+300000L
    }
    companion object {
        private const val NOTICE=18272
        private const val CHANNEL="trusted-computers"
        private const val STOP="pause-devices"
        private var service:TrustedDeviceService?=null
        internal var pairing:Pairing?=null
            private set
        internal var message=""
        internal fun running() = service!=null
        internal fun online(id:String) = service?.links?.get(id)?.online==true
        internal fun pending(id:String) = service?.links?.get(id)?.exchange?.removal?.takeIf { System.nanoTime()<it.until }
        internal fun decide(id:String, item:DeviceExchange.Removal, yes:Boolean):String {
            val s=service ?: return "expired"
            val result=s.links[id]?.exchange?.decide(item,yes) ?: "expired"
            s.store.record(id, when(result){"deleted"->"已移入回收站"; "rejected"->"拒绝删除";else->"删除未执行"})
            s.notice()
            return result
        }
        internal fun cancelPair() {
            pairing?.let { service?.drop(it.grant.id) }
            pairing=null
            service?.refresh()
        }
        internal fun revoke(ctx:Context,id:String) {
            service?.drop(id)
            DeviceStore(ctx).revoke(id)
            service?.refresh()
        }
        internal fun pause(ctx:Context) {
            DeviceStore(ctx).enabled=false
            pairing=null
            service?.shutdown()
        }
        @JvmStatic fun resumeIfEnabled(ctx:Context) {
            if(!running() && DeviceStore(ctx).enabled) start(ctx)
        }
        internal fun start(ctx:Context, pair:Pairing?=null) {
            try {
                require(ctx.getString(R.string.device_admission).isNotEmpty())
                require(NotificationManagerCompat.from(ctx).areNotificationsEnabled())
                if(pair!=null) { require(pairing==null); pairing=pair }
                DeviceStore(ctx).enabled=true
                message=""
                ContextCompat.startForegroundService(ctx,Intent(ctx,TrustedDeviceService::class.java))
            } catch (_:Exception) {
                if (pairing===pair) pairing=null
                message="请允许通知并使用支持电脑连接的安装包，然后恢复连接。"
            }
        }
    }

    private val links=mutableMapOf<String,Link>()
    private val store by lazy { DeviceStore(this) }
    private val main=Handler(Looper.getMainLooper())
    private val worker=Executors.newSingleThreadExecutor()
    private val slots=Semaphore(5)
    private val client=OkHttpClient.Builder().connectTimeout(10,TimeUnit.SECONDS)
        .readTimeout(0,TimeUnit.MILLISECONDS).followRedirects(false).followSslRedirects(false)
        .pingInterval(20,TimeUnit.SECONDS).build()
    private val endpoint by lazy {
        requireNotNull(getString(R.string.phone_relay).toHttpUrlOrNull()?.resolve("/circlenote-devices/v1/phone"))
            .also { require(it.isHttps) }
    }
    private val tick=object:Runnable {
        override fun run() {
            if (service!==this@TrustedDeviceService) return
            if (links.values.any { !it.active() }) refresh()
            if (service===this@TrustedDeviceService) { notice(); main.postDelayed(this,15000) }
        }
    }
    private var lastNotice=""
    private fun notice() {
        val reviewing=links.keys.any { pending(it)!=null }
        val text=when {
            reviewing -> "有删除请求，请到设置 → 电脑与 Agent 连接 → 已授权电脑确认"
            pairing!=null -> "等待电脑配对 · 配对码仅用一次"
            else -> "已连接 " + links.values.count { it.online } + " 台 · 可在设置中逐台撤销"
        }
        if (text==lastNotice) return
        val stop=PendingIntent.getService(this,NOTICE,Intent(this,javaClass).setAction(STOP),PendingIntent.FLAG_IMMUTABLE)
        val open=PendingIntent.getActivity(this,NOTICE,Intent(this,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)
        val n=NotificationCompat.Builder(this,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_upload)
            .setContentTitle("CircleNote · 电脑连接").setContentText(text).setOngoing(true).setOnlyAlertOnce(true)
            .setContentIntent(open).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel,"全部暂停",stop).build()
        startForeground(NOTICE,n)
        lastNotice=text
    }
    override fun onBind(intent:Intent?)=null
    override fun onStartCommand(intent:Intent?, flags:Int, startId:Int):Int {
        if(intent?.action==STOP) { pause(this); stopSelf(); return START_NOT_STICKY }
        try {
            if(Build.VERSION.SDK_INT>=26) getSystemService(NotificationManager::class.java)
                .createNotificationChannel(NotificationChannel(CHANNEL,"电脑连接",NotificationManager.IMPORTANCE_LOW))
            service=this
            notice()
            main.removeCallbacks(tick)
            main.postDelayed(tick,15000)
            refresh()
        } catch(_:Exception) { message="暂时无法启动连接，请回到前台后恢复。"; shutdown() }
        return START_NOT_STICKY
    }
    private fun drop(id:String) { links.remove(id)?.close() }
    private fun refresh() {
        if(service!==this) return
        if(pairing?.let { SystemClock.elapsedRealtime()>=it.until }==true) pairing=null
        val entries=store.all().filter { it.active() }.associateBy { it.id }.toMutableMap()
        pairing?.let { entries[it.grant.id]=it.grant }
        for(id in links.keys.toList()) if(id !in entries) drop(id)
        if (entries.isEmpty() || !store.enabled) { store.enabled=false; shutdown(); return }
        for((id,g) in entries) if(id !in links) {
            val link=Link(g,pairing?.takeIf { it.grant.id==id })
            links[id]=link
            link.connect()
        }
        notice()
    }
    private fun shutdown() {
        if(service===this) { service=null; pairing=null }
        main.removeCallbacks(tick)
        links.keys.toList().forEach(::drop)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }
    override fun onDestroy() {
        shutdown()
        worker.shutdownNow()
        super.onDestroy()
    }
    override fun onTimeout(startId:Int,fgsType:Int) {
        message="系统已结束后台连接，回到前台可恢复。"
        shutdown()
    }
    private fun atomic(file:File, bytes:ByteArray) {
        file.parentFile!!.mkdirs()
        val a=android.util.AtomicFile(file)
        val stream=a.startWrite()
        try { stream.write(bytes); a.finishWrite(stream) }
        catch (e:Exception) { a.failWrite(stream); throw e }
    }

    private inner class Link(val g:DeviceGrant,val pair:Pairing?) {
        @Volatile private var socket:WebSocket?=null
        @Volatile private var closed=false
        var online=false
        var exchange:DeviceExchange?=null
        private var tries=0
        fun active() = !closed && g.active() && (pair==null || SystemClock.elapsedRealtime()<pair.until)
        fun close() {
            closed=true
            online=false
            socket?.close(1000,null)
            socket=null
            exchange=null
        }
        fun connect() {
            if(!active() || socket!=null) return
            val protocol=PhoneProtocol(pair?.code ?: g.secret,96000)
            val req=Request.Builder().url(endpoint).header("Authorization","Bearer "+protocol.channel)
                .header("X-CircleNote-App",getString(R.string.device_admission)).build()
            socket=client.newWebSocket(req,object:WebSocketListener() {
                private var count=0
                override fun onOpen(ws:WebSocket,response:Response) {
                    main.post {
                        if(ws!==socket || !active()) { ws.cancel(); return@post }
                        if(pair==null) exchange=DeviceExchange(File(filesDir,"notebooks"),packageName,g.folders,g.write,
                            g.label,::atomic) { active() && ws===socket }
                        online=true
                        tries=0
                        notice()
                    }
                }
                override fun onMessage(ws:WebSocket,text:String) {
                    if(text.length>131072) { ws.cancel(); return }
                    main.post {
                        if(!active() || socket!==ws || !slots.tryAcquire()) return@post
                        val scope=exchange
                        worker.execute {
                            try {
                                val (id,query)=protocol.receive(JSONObject(text))
                                val tool=query.getString("tool")
                                if (pair!=null) {
                                    if(tool=="pair") main.post paired@{
                                        if(pairing!==pair || socket!==ws || !active()) return@paired
                                        if(query.optJSONObject("args")?.optString("app")!=packageName) {
                                            ws.send(protocol.reply(id,JSONObject().put("error","wrong_app")))
                                            return@paired
                                        }
                                        try {
                                            store.put(g)
                                            val result=JSONObject().put("secret",g.secret).put("app",packageName)
                                                .put("id",g.id).put("label",g.label)
                                            ws.send(protocol.reply(id,result))
                                            pairing=null
                                            drop(g.id)
                                            refresh()
                                        } catch(_:Exception) { message="未能保存设备授权"; cancelPair() }
                                    }
                                } else {
                                    val answer=requireNotNull(scope).run(query)
                                    val response=protocol.reply(id,answer)
                                    main.post reply@{
                                        if(socket!==ws || !active()) return@reply
                                        ws.send(response)
                                        val action=when {
                                            answer.has("error") -> "请求未执行"
                                            tool=="read" && query.optJSONObject("args")?.optInt("offset")==0 -> "读取笔记"
                                            tool=="list" -> "浏览文件夹"
                                            tool=="save" -> "已保存修改"
                                            tool=="delete" -> "申请删除"
                                            else -> ""
                                        }
                                        if(action.isNotEmpty()) store.record(g.id,action)
                                        if(tool=="delete") notice()
                                        if(++count>=590) ws.close(1000,null)
                                    }
                                }
                            } catch(_:Exception) {
                                // Never log malformed packets or return unauthenticated data.
                            } finally { slots.release() }
                        }
                    }
                }
                override fun onClosing(ws:WebSocket,code:Int,reason:String) { ws.close(1000,null) }
                override fun onClosed(ws:WebSocket,code:Int,reason:String) = retry(ws)
                override fun onFailure(ws:WebSocket,t:Throwable,response:Response?) = retry(ws)
                private fun retry(ws:WebSocket) {
                    main.post {
                        if(socket!==ws) return@post
                        socket=null
                        exchange=null
                        online=false
                        notice()
                        main.postDelayed({ connect() }, minOf(30000L,1000L shl minOf(tries++,5)))
                    }
                }
            })
        }
    }
}
