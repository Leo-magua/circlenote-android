package com.circlenote.standalone

import java.io.ByteArrayOutputStream
import java.io.File
import java.security.KeyPairGenerator
import java.security.Signature
import java.util.Base64
import java.util.zip.GZIPOutputStream
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class UiBundleTest {
    @get:Rule val tmp = TemporaryFolder()
    private val js = "const app=1".toByteArray()
    private val index = """<script src="/assets/index.js"></script>""".toByteArray()
    private val keys = KeyPairGenerator.getInstance("EC").apply { initialize(256) }.generateKeyPair()
    private fun signed(path:String="assets/index.js", shell:Int=30, size:Int=js.size): ByteArray {
        val entry = JSONObject().put("path","index.html").put("bytes",index.size).put("hash",sha256(index))
        val script = JSONObject().put("path",path).put("bytes",size).put("hash",sha256(js))
        val payload = JSONObject().put("channel","com.circlenote.standalone/ui-v1")
            .put("shell",shell).put("revision",1).put("files",JSONArray().put(entry).put(script)).toString()
        val signature = Signature.getInstance("SHA256withECDSA").run {
            initSign(keys.private); update(payload.toByteArray()); sign()
        }
        return JSONObject().put("payload",payload).put("signature",Base64.getEncoder().encodeToString(signature))
            .toString().toByteArray()
    }
    private fun verify(bytes:ByteArray) = verifyRelease(bytes,30,keys.public.encoded) { Base64.getDecoder().decode(it) }
    private fun pack(bytes:ByteArray) = ByteArrayOutputStream().also { stream ->
        GZIPOutputStream(stream).use { it.write(bytes) }
    }.toByteArray()

    @Test fun apkRequiresMatchingSignedChannelSizeAndHash() {
        val pkg = "com.circlenote.standalone"
        fun apk(channel:String=pkg+"/apk-v1", size:Long=1024, hash:String=sha256(js)): ByteArray {
            val payload = JSONObject().put("channel",channel).put("versionCode",37)
                .put("versionName","0.1.27").put("bytes",size).put("sha256",hash).toString()
            val signature = Signature.getInstance("SHA256withECDSA").run {
                initSign(keys.private); update(payload.toByteArray()); sign()
            }
            return JSONObject().put("payload",payload).put("signature",Base64.getEncoder().encodeToString(signature))
                .toString().toByteArray()
        }
        fun parse(raw:ByteArray) = verifyApkRelease(raw, pkg, keys.public.encoded) { Base64.getDecoder().decode(it) }
        assertEquals(37L, parse(apk()).version)
        for (bad in listOf(signed(), apk("other/apk-v1"), apk(size=160000001L), apk(hash="../file"),
            String(apk()).replace("0.1.27","0.1.28").toByteArray())) {
            assertThrows(IllegalArgumentException::class.java) { parse(bad) }
        }
    }

    @Test fun fileLevelDelta() {
        val dir = File(tmp.root,"trial")
        val transfer = assembleUi(verify(signed()),dir,{ if(it.path=="index.html") index else null }) {
            assertEquals(sha256(js),it)
            pack(js)
        }
        assertEquals(1,transfer.fetched)
        assertArrayEquals(js, File(dir,"assets/index.js").readBytes())
        val unchanged = assembleUi(verify(signed()),File(tmp.root,"same"),{ File(dir,it.path).readBytes() }) {
            error("unchanged assets must not be downloaded")
        }
        assertEquals(0, unchanged.size)
    }
    @Test fun rejectWrongShellPathsSizesAndAlteredSignature() {
        for (bad in listOf(signed("../bad.js"),signed("index.html"),signed(shell=29),signed(size=MAX_UI_FILE+1),
            String(signed()).replace("index.js","other.js").toByteArray())) {
            assertThrows(IllegalArgumentException::class.java) { verify(bad) }
        }
    }
    @Test fun failedAssemblyDoesNotExposePartialFiles() {
        val stage = File(tmp.root,"partial")
        for (bad in listOf(js+js, ByteArray(js.size))) {
            assertThrows(IllegalArgumentException::class.java) {
                assembleUi(verify(signed()),stage,{ if(it.path=="index.html") index else null }) { pack(bad) }
            }
            assertFalse(stage.exists())
        }
    }
    @Test fun missingReferenceFailsAndCorruptCacheIsReplaced() {
        val dir = File(tmp.root,"trial")
        assertThrows(IllegalArgumentException::class.java) {
            assembleUi(verify(signed("assets/missing.js")),dir,{ if(it.path=="index.html") index else js }) { error("unexpected") }
        }
        val transfer = assembleUi(verify(signed()),dir,{ if(it.path=="index.html") index else byteArrayOf(1) }) { pack(js) }
        assertEquals(1,transfer.fetched)
    }
}
