package com.circlenote.standalone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.toByteString
import org.json.JSONArray
import org.json.JSONObject

internal class DeviceGrant(val label:String, val folders:Set<String>, val write:Boolean, val expires:Long,
                          val id:String=UUID.randomUUID().toString(), val secret:String=PhoneProtocol().code) {
    fun active() = expires==0L || System.currentTimeMillis()<expires
    fun summary() = (if(write) "读写" else "只读") + " · " +
        if(expires==0L) "长期" else "至 " + android.text.format.DateFormat.format("yyyy-MM-dd HH:mm",expires)
}

internal class DeviceStore(ctx:Context) {
    private val prefs=ctx.getSharedPreferences("trusted-computers",Context.MODE_PRIVATE)
    var enabled:Boolean
        get()=prefs.getBoolean("enabled",false)
        set(value) { prefs.edit().putBoolean("enabled",value).apply() }
    private val key by lazy {
        val alias="CircleNote-Devices-v1"
        val vault=KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        vault.getKey(alias,null) as? SecretKey ?: KeyGenerator.getInstance("AES","AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256).build())
            generateKey()
        }
    }
    private fun seal(id:String, data:ByteArray):String {
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key)
        cipher.updateAAD(id.toByteArray())
        return (cipher.iv+cipher.doFinal(data)).toByteString().base64()
    }
    private fun open(id:String):String {
        val raw=requireNotNull(prefs.getString(id,null)?.decodeBase64()).toByteArray()
        val cipher=Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key,GCMParameterSpec(128,raw.copyOf(12)))
        cipher.updateAAD(id.toByteArray())
        return String(cipher.doFinal(raw,12,raw.size-12),Charsets.UTF_8)
    }
    fun put(g:DeviceGrant) {
        val raw=JSONObject().put("label",g.label).put("folders",JSONArray(g.folders.toList())).put("write",g.write)
            .put("expires",g.expires).put("secret",g.secret)
        check(prefs.edit().putString("key-"+g.id,seal("key-"+g.id,raw.toString().toByteArray())).commit())
    }
    fun all():List<DeviceGrant> = prefs.all.keys.filter { it.startsWith("key-") }.map { id ->
        val raw=JSONObject(open(id))
        val folders=raw.getJSONArray("folders")
        DeviceGrant(raw.getString("label"),(0 until folders.length()).map { folders.getString(it) }.toSet(),
            raw.getBoolean("write"),raw.getLong("expires"),id.removePrefix("key-"),raw.getString("secret"))
    }.sortedBy { it.label }
    fun revoke(id:String) { check(prefs.edit().remove("key-"+id).remove("log-"+id).commit()) }
    fun log(id:String) = runCatching { open("log-"+id) }.getOrDefault("")
    fun record(id:String, action:String) {
        if (!prefs.contains("key-"+id)) return
        val now=android.text.format.DateFormat.format("MM-dd HH:mm",System.currentTimeMillis())
        val events=("$now  $action\n"+log(id)).lines().take(6).joinToString("\n")
        prefs.edit().putString("log-"+id,seal("log-"+id,events.toByteArray())).apply()
    }
}
