package com.circlenote.standalone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Credentials are encrypted with a non-exportable Android Keystore key. */
class CloudStore(context: Context) {
    private val prefs = context.getSharedPreferences("cloud-asr-v1", Context.MODE_PRIVATE)
    private val alias = "com.circlenote.standalone.cloud.v1"
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    private fun read(): JSONObject {
        val encoded = prefs.getString("encrypted", null) ?: return JSONObject().put("active", "stepfun").put("profiles", JSONObject())
        val payload = JSONObject(encoded)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(payload.getString("iv"), Base64.NO_WRAP)))
        return JSONObject(String(cipher.doFinal(Base64.decode(payload.getString("data"), Base64.NO_WRAP)), Charsets.UTF_8))
    }
    private fun write(value: JSONObject) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE, key())
        val payload = JSONObject().put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .put("data", Base64.encodeToString(cipher.doFinal(value.toString().toByteArray(Charsets.UTF_8)), Base64.NO_WRAP))
        check(prefs.edit().putString("encrypted", payload.toString()).commit()) { "设置保存失败" }
    }
    @Synchronized fun get(provider: String): JSONObject = CloudProtocol.upgrade(read().getJSONObject("profiles").optJSONObject(provider) ?: CloudProtocol.defaults(provider))
    @Synchronized fun public(): JSONObject {
        val stored = read(); val profiles = JSONObject()
        for (p in CloudProtocol.providers) profiles.put(p, CloudProtocol.metadata(get(p)))
        return JSONObject().put("active", stored.optString("active", "stepfun")).put("profiles", profiles)
    }
    @Synchronized fun save(input: JSONObject): JSONObject {
        val stored = read(); val provider = input.optString("provider")
        val cfg = CloudProtocol.normalize(input, stored.getJSONObject("profiles").optJSONObject(provider))
        stored.getJSONObject("profiles").put(provider, cfg); stored.put("active", provider); write(stored); return public()
    }
    @Synchronized fun clear(provider: String): JSONObject {
        val stored = read(); val cfg = stored.getJSONObject("profiles").optJSONObject(provider) ?: CloudProtocol.defaults(provider)
        cfg.put("apiKey", ""); cfg.put("accessKey", ""); stored.getJSONObject("profiles").put(provider, cfg)
        write(stored); return public()
    }
}
