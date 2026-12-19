package com.circlenote.standalone

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import android.util.Base64
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

internal data class ApkRelease(val version: Long, val label: String, val hash: String, val bytes: Long)

internal fun verifyApkRelease(raw: ByteArray, pkg: String, key: ByteArray, decode: (String) -> ByteArray): ApkRelease {
    val meta = verifiedPayload(raw, key, decode)
    require(meta.getString("channel") == "$pkg/apk-v1")
    val release = ApkRelease(meta.getLong("versionCode"), meta.getString("versionName"),
        meta.getString("sha256"), meta.getLong("bytes"))
    require(release.version in 1L..2100000000L && release.label.matches(Regex("[a-zA-Z0-9.+_-]{1,64}")))
    require(release.hash.matches(Regex("[a-f0-9]{64}")) && release.bytes in 1L..160000000L)
    return release
}

internal fun <T> downloadUpdate(base: String, name: String, read: (InputStream) -> T): T {
    require(base.startsWith("https://"))
    val conn = URL("$base/$name").openConnection() as HttpURLConnection
    try {
        conn.connectTimeout = 8000
        conn.readTimeout = 20000
        conn.instanceFollowRedirects = false
        conn.useCaches = false
        conn.setRequestProperty("Accept-Encoding", "identity")
        conn.setRequestProperty("Cache-Control", "no-cache")
        if (conn.responseCode != 200) throw IOException("HTTP " + conn.responseCode)
        return conn.inputStream.use(read)
    } finally { conn.disconnect() }
}

@Suppress("DEPRECATION")
private fun signers(info: PackageInfo) =
    (if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners else info.signatures)
        ?.toSet().orEmpty()

/** Only a user-selected, authenticated version may be passed to the system installer. */
internal class AppUpdate(private val app: Context, val base: String, private val shell: Int) {
    @Volatile var available: ApkRelease? = null
        private set
    @Volatile var unavailable = false
        private set

    fun check(key: ByteArray) {
        if (base.isEmpty()) return
        try {
            val raw = downloadUpdate(base, "apk.json") { it.bounded(8192) }
            val next = verifyApkRelease(raw, app.packageName, key) { Base64.decode(it, Base64.DEFAULT) }
            available = next.takeIf { it.version > shell }
            unavailable = false
        } catch (_: Exception) {
            unavailable = true // UI updates and offline imports still work.
        }
    }

    @Suppress("DEPRECATION")
    fun prepare(version: Long): Intent {
        val next = requireNotNull(available)
        require(version == next.version && version > shell)
        val folder = File(app.cacheDir, "app-updates").apply { mkdirs() }
        val file = File(folder, next.hash + ".apk")
        folder.listFiles()?.filter { it != file }?.forEach { it.delete() }
        val tmp = File(folder, "download.part")
        try {
            val digest = MessageDigest.getInstance("SHA-256")
            var total = 0L
            downloadUpdate(base, next.hash + ".apk") { input ->
                tmp.outputStream().use { output ->
                    val buffer = ByteArray(65536)
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        total += n
                        require(total <= next.bytes)
                        digest.update(buffer, 0, n)
                        output.write(buffer, 0, n)
                    }
                }
            }
            require(total == next.bytes && digest.digest().joinToString("") { "%02x".format(it) } == next.hash)
            check(tmp.renameTo(file))
            val pm = app.packageManager
            val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
            val apk = requireNotNull(pm.getPackageArchiveInfo(file.path, flags))
            val code = if (Build.VERSION.SDK_INT >= 28) apk.longVersionCode else apk.versionCode.toLong()
            require(apk.packageName == app.packageName && code == version && apk.versionName == next.label)
            val current = signers(pm.getPackageInfo(app.packageName, flags))
            require(current.isNotEmpty() && signers(apk) == current)
            val uri = FileProvider.getUriForFile(app, app.packageName + ".fileprovider", file)
            return Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (failure: Exception) {
            file.delete()
            throw failure
        } finally { tmp.delete() }
    }
}
