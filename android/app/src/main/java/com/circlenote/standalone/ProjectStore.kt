package com.circlenote.standalone

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class ProjectCatalog(private val ctx: Context) {
    private val prefs = ctx.getSharedPreferences("github-sources", Context.MODE_PRIVATE)
    fun sources(): List<ProjectSource> {
        val saved = prefs.getString("sources", null) ?: return emptyList()
        val arr = JSONArray(saved)
        return (0 until arr.length()).map { ProjectSource.parse(arr.getJSONObject(it)) }
    }
    fun get(id: String?) = sources().first { it.id == id }
    fun save(sources: List<ProjectSource>) {
        require(sources.distinctBy { it.uniqueKey }.size == sources.size)
        check(prefs.edit().putString("sources", JSONArray(sources.map { it.json() }).toString()).commit())
    }
}

internal data class ProjectDraft(val base: String, val html: String)
internal data class FlushResult(val synced: Int, val conflicts: Int, val failed: Int)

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
    private val legacy = !source.isVault && source.id == ProjectSource().id
    private val scope = if (legacy) "" else "-" + source.id
    private val root = File(ctx.noBackupFilesDir, "project-pages$scope").apply { mkdirs() }
    private val pref = ctx.getSharedPreferences("github-project-v1$scope", Context.MODE_PRIVATE)
    private val credential = EncryptedGitHubToken(ctx, scope)
    val connected get() = credential.connected
    fun clear() = credential.clear()
    fun remember(token: String) = credential.remember(token)
    fun updateFile(shell: Int, name: String): ByteArray {
        require(!source.isVault && source.repo.equals(UI_REPO, true))
        return githubUi(shell, name, credential.token())
    }
    fun cloud(secret: String = credential.token()): CloudVault = if (source.isVault) {
        VaultCloud({ method, route, body -> vaultApi(source.endpoint, secret, method, route, body) }, source)
    } else {
        ProjectCloud(
            { method, repoPath, body -> githubApi(source, secret, method, repoPath, body) },
            { Base64.encodeToString(it, Base64.NO_WRAP) },
            { Base64.decode(it, Base64.DEFAULT) },
            source,
        )
    }

    private val seeds by lazy { if (legacy) ctx.assets.list("project-snapshot").orEmpty().toList() else emptyList() }

    fun headSha(): String? = pref.getString("headSha", null)?.takeIf { it.isNotBlank() }
    fun syncedAt(): Long = pref.getLong("syncedAt", 0L)

    private fun readShaMap(): MutableMap<String, String> {
        val raw = pref.getString("shas", null) ?: return mutableMapOf()
        val obj = runCatching { JSONObject(raw) }.getOrNull() ?: return mutableMapOf()
        val map = mutableMapOf<String, String>()
        for (k in obj.keys()) map[k] = obj.optString(k)
        return map
    }

    fun remoteSha(name: String): String? = readShaMap()[name]?.takeIf { it.isNotBlank() }

    fun refreshIndex(api: CloudVault = cloud(), force: Boolean = false): List<String> {
        val snapshot = api.syncIndex(if (force) null else headSha())
        val now = System.currentTimeMillis()
        if (!snapshot.changed) {
            check(pref.edit().putLong("syncedAt", now).commit())
            return files()
        }
        val names = snapshot.entries.map { it.path }
        val shaJson = JSONObject()
        for (entry in snapshot.entries) {
            if (entry.sha.isNotBlank()) shaJson.put(entry.path, entry.sha)
        }
        val editor = pref.edit()
            .putStringSet("index", names.toSet())
            .putString("shas", shaJson.toString())
            .putLong("syncedAt", now)
        if (snapshot.headSha != null) {
            editor.putString("headSha", snapshot.headSha)
            editor.putStringSet("annotationIndex", snapshot.annotationPaths)
            editor.putBoolean("annotationIndexKnown", true)
        } else {
            editor.remove("headSha")
            editor.remove("annotationIndexKnown")
        }
        check(editor.commit())
        pruneDeletedCache(names.toSet())
        return names
    }

    private fun pruneDeletedCache(activeNames: Set<String>) {
        val cached = root.walkTopDown().filter { it.isFile }.toList()
        for (item in cached) {
            val rel = item.relativeTo(root).invariantSeparatorsPath
            if (rel.startsWith(".annotations/")) continue
            if (rel.endsWith(".draft") || rel.endsWith(".draft.bak") || rel.endsWith(".bak")) continue
            if (validProject(rel) && rel !in activeNames && !hasDraft(rel)) {
                item.delete()
            }
        }
    }

    fun cacheWithSha(page: ProjectFile) {
        cache(page)
        val shas = readShaMap().apply { put(page.name, page.sha) }
        val shaJson = JSONObject()
        for ((k, v) in shas) shaJson.put(k, v)
        pref.edit().putString("shas", shaJson.toString()).apply()
    }

    fun recordFile(page: ProjectFile) {
        cache(page)
        val index = (pref.getStringSet("index", null)?.toMutableSet() ?: mutableSetOf()).apply { add(page.name) }
        val shas = readShaMap().apply { put(page.name, page.sha) }
        val shaJson = JSONObject()
        for ((k, v) in shas) shaJson.put(k, v)
        check(pref.edit()
            .putStringSet("index", index)
            .putString("shas", shaJson.toString())
            .remove("headSha")
            .putLong("syncedAt", System.currentTimeMillis())
            .commit())
    }

    fun recordDeleted(name: String) {
        synchronized(draftLock) {
            file(name).delete()
            file(name, ".draft").delete()
            annotationFile(name).delete()
        }
        val index = (pref.getStringSet("index", null)?.toMutableSet() ?: mutableSetOf()).apply { remove(name) }
        val shas = readShaMap().apply { remove(name) }
        val shaJson = JSONObject()
        for ((k, v) in shas) shaJson.put(k, v)
        val annIndex = (pref.getStringSet("annotationIndex", null)?.toMutableSet() ?: mutableSetOf()).apply { remove(name) }
        check(pref.edit()
            .putStringSet("index", index)
            .putString("shas", shaJson.toString())
            .putStringSet("annotationIndex", annIndex)
            .remove("headSha")
            .putLong("syncedAt", System.currentTimeMillis())
            .commit())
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

    private fun annotationFile(name: String): AtomicFile {
        require(validProject(name))
        return AtomicFile(File(root, ".annotations/$name.json"))
    }

    fun available(name: String) = name in seeds || file(name).baseFile.exists()
    fun hasDraft(name: String) = file(name, ".draft").baseFile.exists()
    fun hasRemoteAnnotations(name: String): Boolean {
        if (!pref.getBoolean("annotationIndexKnown", false)) return true
        return name in (pref.getStringSet("annotationIndex", null) ?: emptySet())
    }

    fun recordAnnotationPresence(name: String, present: Boolean) {
        if (!pref.getBoolean("annotationIndexKnown", false)) return
        val annIndex = (pref.getStringSet("annotationIndex", null)?.toMutableSet() ?: mutableSetOf())
        if (present) annIndex.add(name) else annIndex.remove(name)
        pref.edit().putStringSet("annotationIndex", annIndex).remove("headSha").apply()
    }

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

    fun cachedAnnotations(name: String): AnnotationSnapshot? {
        val target = annotationFile(name)
        if (!target.baseFile.exists() && !File(root, ".annotations/$name.json.bak").exists()) return null
        return runCatching {
            val data = JSONObject(String(target.readFully()))
            AnnotationSnapshot(
                sha = data.optString("sha").takeIf { it.isNotBlank() },
                revision = data.optInt("revision", 0),
                annotations = data.optJSONArray("annotations") ?: JSONArray(),
            )
        }.getOrNull()
    }

    fun cacheAnnotations(name: String, snapshot: AnnotationSnapshot) {
        val payload = JSONObject()
            .put("sha", snapshot.sha ?: "")
            .put("revision", snapshot.revision)
            .put("annotations", snapshot.annotations)
            .toString()
        put(annotationFile(name), payload)
    }

    companion object { private val draftLock = Any() }
    fun draft(name: String): ProjectDraft? = synchronized(draftLock) {
        val target = file(name, ".draft")
        if (!target.baseFile.exists() && !File(root, "$name.draft.bak").exists()) return null
        val data = JSONObject(String(target.readFully()))
        return ProjectDraft(data.getString("base"), data.getString("html"))
    }
    fun reconcile(name: String, sha: String?): ProjectDraft? = synchronized(draftLock) {
        val pending = draft(name) ?: return null
        if (sha != null && blobId(pending.html) == sha) {
            discard(name)
            return null
        }
        pending
    }
    fun saveDraft(name: String, draft: ProjectDraft) = synchronized(draftLock) {
        put(file(name, ".draft"), JSONObject().put("base", draft.base).put("html", draft.html).toString())
    }
    fun discard(name: String) = synchronized(draftLock) { file(name, ".draft").delete() }

    fun pendingDrafts(): List<Pair<String, ProjectDraft>> {
        val names = root.walkTopDown()
            .filter { it.isFile && it.name.endsWith(".draft") }
            .map { it.relativeTo(root).invariantSeparatorsPath.removeSuffix(".draft") }
            .filter(::validProject)
            .distinct()
            .sorted()
            .toList()
        return names.mapNotNull { name -> draft(name)?.let { name to it } }
    }

    fun flushPendingDrafts(api: CloudVault = cloud()): FlushResult {
        var synced = 0
        var conflicts = 0
        var failed = 0
        for ((name, pending) in pendingDrafts()) {
            try {
                if (!canAutoPublishDraft(name, pending.html, cached(name)?.html)) {
                    failed++
                    continue
                }
                val saved = api.update(ProjectFile(name, pending.html), pending.base)
                recordFile(saved)
                synchronized(draftLock) {
                    if (draft(name) == pending) discard(name)
                }
                synced++
            } catch (_: ProjectConflict) {
                conflicts++
            } catch (_: Exception) {
                failed++
            }
        }
        return FlushResult(synced, conflicts, failed)
    }
}

internal fun canAutoPublishDraft(name: String, draftHtml: String, cachedOriginal: String?): Boolean {
    if (noteExtension(name) != ".html") return true
    if (draftHtml.isBlank()) return false
    if (cachedOriginal != null && ProjectText.markdown(cachedOriginal) != null) {
        if (ProjectText.markdown(draftHtml) == null) return false
    }
    return true
}
