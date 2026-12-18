package com.circlenote.standalone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject
import org.json.JSONArray

internal class ProjectCatalog(private val ctx: Context) {
    private val prefs = ctx.getSharedPreferences("github-sources", Context.MODE_PRIVATE)
    fun sources(): List<ProjectSource> {
        val saved = prefs.getString("sources", null) ?: return emptyList()
        val arr = JSONArray(saved)
        return (0 until arr.length()).map { ProjectSource.parse(arr.getJSONObject(it)) }
    }
    fun get(id: String?) = sources().first { it.id == id }
    fun save(sources: List<ProjectSource>) {
        require(sources.distinctBy { it.repo.lowercase() }.size == sources.size)
        check(prefs.edit().putString("sources", JSONArray(sources.map { it.json() }).toString()).commit())
    }
}

internal data class ProjectDraft(val base: String, val html: String)

internal class EncryptedGitHubToken(ctx: Context, scope: String) {
    private val pref = ctx.getSharedPreferences("github-project-v1$scope", Context.MODE_PRIVATE)
    private val alias = "com.circlenote.standalone.github.v1$scope"
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }
    val connected get() = pref.contains("data")
    fun clear() { check(pref.edit().remove("data").remove("iv").commit()) }
    fun remember(token: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val bytes = cipher.doFinal(token.toByteArray())
        check(pref.edit().putString("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
            .putString("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP)).commit())
    }
    fun token(): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(pref.getString("iv", ""), Base64.DEFAULT)))
        return String(cipher.doFinal(Base64.decode(pref.getString("data", ""), Base64.DEFAULT)), Charsets.UTF_8)
    }
}

internal class ProjectStore(private val ctx: Context, val source: ProjectSource) {
    // Reuse 0.1.19's directory and credentials only for the exact original GitHub path.
    private val legacy = source.id == ProjectSource().id
    private val scope = if (legacy) "" else "-" + source.id
    private val root = File(ctx.noBackupFilesDir, "project-pages$scope").apply { mkdirs() }
    private val pref = ctx.getSharedPreferences("github-project-v1$scope", Context.MODE_PRIVATE)
    private val credential = EncryptedGitHubToken(ctx, scope)
    val connected get() = credential.connected
    fun clear() = credential.clear()
    fun remember(token: String) = credential.remember(token)
    fun updateFile(shell: Int, name: String): ByteArray {
        require(source.repo.equals(UI_REPO, true))
        return githubUi(shell, name, credential.token())
    }
    fun cloud(secret: String = credential.token()) = ProjectCloud({ path, body -> githubRequest(source, secret, path, body) },
        { Base64.encodeToString(it, Base64.NO_WRAP) }, { Base64.decode(it, Base64.DEFAULT) }, source)

    private val seeds by lazy { if (legacy) ctx.assets.list("project-snapshot").orEmpty().toList() else emptyList() }
    fun refreshIndex(api: ProjectCloud = cloud()): List<String> {
        val names = api.list()
        check(pref.edit().putStringSet("index", names.toSet()).commit())
        return names
    }
    fun files(): List<String> {
        val paths = root.walkTopDown().filter { it.isFile }.map { it.relativeTo(root).invariantSeparatorsPath }.toList()
        val drafts = paths.filter { it.endsWith(".draft") }.map { it.removeSuffix(".draft") }
        val index = pref.getStringSet("index", null)?.toList() ?: (seeds + paths)
        return (index + drafts).filter(::validProject).distinct().sorted()
    }
    private fun file(name: String, suffix: String = ""): AtomicFile {
        require(validProject(name))
        return AtomicFile(File(root, name + suffix))
    }
    fun available(name: String) = name in seeds || file(name).baseFile.exists()
    fun hasDraft(name: String) = file(name, ".draft").baseFile.exists()
    private fun put(target: AtomicFile, data: String) {
        target.baseFile.parentFile?.mkdirs()
        val stream = target.startWrite()
        try { stream.write(data.toByteArray()); target.finishWrite(stream) }
        catch (e: Exception) { target.failWrite(stream); throw e }
    }
    fun cached(name: String): ProjectFile? {
        val target = file(name)
        if (target.baseFile.exists() || File(root, "$name.bak").exists()) return ProjectFile(name, String(target.readFully()))
        if (name !in seeds) return null
        return ProjectFile(name, ctx.assets.open("project-snapshot/$name").bufferedReader().use { it.readText() })
    }
    fun cache(page: ProjectFile) = put(file(page.name), page.html)
    companion object { private val draftLock = Any() }
    fun draft(name: String): ProjectDraft? = synchronized(draftLock) {
        val target = file(name, ".draft")
        if (!target.baseFile.exists() && !File(root,"$name.draft.bak").exists()) return null
        val data = JSONObject(String(target.readFully()))
        return ProjectDraft(data.getString("base"), data.getString("html"))
    }
    fun reconcile(name:String, sha:String?): ProjectDraft? = synchronized(draftLock) {
        val pending = draft(name) ?: return null
        if (sha != null && blobId(pending.html) == sha) {
            discard(name)
            return null
        }
        pending
    }
    fun saveDraft(name: String, draft: ProjectDraft) = synchronized(draftLock) { put(file(name, ".draft"),
        JSONObject().put("base", draft.base).put("html", draft.html).toString()) }
    fun discard(name: String) = synchronized(draftLock) { file(name, ".draft").delete() }
}
