package com.circlenote.standalone

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.zip.GZIPInputStream
import org.json.JSONObject

internal data class UiAsset(val path: String, val bytes: Int, val hash: String)
internal data class UiRelease(val revision: Long, val files: List<UiAsset>)
internal data class UiTransfer(val fetched: Int, val size: Int)
internal const val MAX_MANIFEST = 128 * 1024
internal const val MAX_UI_FILE = 6 * 1024 * 1024
internal const val MAX_UI_TOTAL = 24 * 1024 * 1024

internal fun InputStream.bounded(limit: Int): ByteArray = use { input ->
    val result = ByteArrayOutputStream()
    val chunk = ByteArray(8192)
    while (true) {
        val n = input.read(chunk)
        if (n < 0) break
        require(result.size() + n <= limit) { "更新文件过大" }
        result.write(chunk, 0, n)
    }
    result.toByteArray()
}

internal fun sha256(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes)
    .joinToString("") { "%02x".format(it) }

/** The signature covers the exact UTF-8 payload, including the platform and every asset. */
internal fun verifiedPayload(raw: ByteArray, publicKey: ByteArray, decode: (String) -> ByteArray): JSONObject {
    require(raw.size <= MAX_MANIFEST)
    val envelope = JSONObject(String(raw, Charsets.UTF_8))
    val payload = envelope.getString("payload")
    val verifier = Signature.getInstance("SHA256withECDSA")
    verifier.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(publicKey)))
    verifier.update(payload.toByteArray())
    require(verifier.verify(decode(envelope.getString("signature")))) { "更新签名无效" }
    return JSONObject(payload)
}

internal fun verifyRelease(raw: ByteArray, shell: Int, publicKey: ByteArray, decode: (String) -> ByteArray): UiRelease {
    val meta = verifiedPayload(raw, publicKey, decode)
    require(meta.getString("channel") == "com.circlenote.standalone/ui-v1" && meta.getInt("shell") == shell) {
        "当前安装包不支持此更新"
    }
    val revision = meta.getLong("revision")
    val list = meta.getJSONArray("files")
    require(revision in 1..Int.MAX_VALUE.toLong() && list.length() in 2..512)
    val paths = mutableSetOf<String>()
    var remaining = MAX_UI_TOTAL
    val asset = Regex("""assets/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,150}\.(js|css|woff2?|svg|png|webp|jpg)""")
    val files = (0 until list.length()).map {
        val obj = list.getJSONObject(it)
        val path = obj.getString("path")
        val hash = obj.getString("hash")
        val size = obj.getInt("bytes")
        require((path == "index.html" || asset.matches(path)) && paths.add(path)) { "界面资源名称无效" }
        require(size in 1..minOf(MAX_UI_FILE, remaining) && hash.matches(Regex("[a-f0-9]{64}")))
        remaining -= size
        UiAsset(path, size, hash)
    }
    require("index.html" in paths && paths.any { it.endsWith(".js") })
    return UiRelease(revision, files)
}

internal fun matchesUiAsset(bytes: ByteArray, entry: UiAsset) =
    bytes.size == entry.bytes && sha256(bytes) == entry.hash

/** Assemble a complete new directory, reusing bytes only after matching signed hashes. */
internal fun assembleUi(
    release: UiRelease, stage: File, local: (UiAsset) -> ByteArray?, download: (String) -> ByteArray
): UiTransfer {
    require(stage.mkdir()) { "无法建立临时目录" }
    var count = 0
    var size = 0
    try {
        for (entry in release.files) {
            val cached = local(entry)?.takeIf { matchesUiAsset(it, entry) }
            val data = cached ?: run {
                val packed = download(entry.hash)
                require(packed.size <= MAX_UI_FILE + 65536)
                count++
                size += packed.size
                val decoded = GZIPInputStream(ByteArrayInputStream(packed)).bounded(entry.bytes)
                require(matchesUiAsset(decoded, entry)) { "增量文件校验失败" }
                decoded
            }
            val file = File(stage, entry.path)
            require(file.canonicalPath.startsWith(stage.canonicalPath + File.separator))
            file.parentFile!!.mkdirs()
            file.writeBytes(data)
        }
        val html = File(stage, "index.html").readText()
        val references = Regex("""(?:src|href)=["']/([^"']+)["']""").findAll(html).map { it.groupValues[1] }.toList()
        require(references.any { it.endsWith(".js") } && references.all { File(stage, it).isFile && release.files.any { f -> f.path == it } }) {
            "缺少启动界面所需的资源"
        }
        return UiTransfer(count, size)
    } catch (failure: Exception) {
        stage.deleteRecursively()
        throw failure
    }
}
