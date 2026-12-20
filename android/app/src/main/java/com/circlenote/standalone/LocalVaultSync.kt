package com.circlenote.standalone

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

internal data class SyncReport(
    val pushed: Int = 0,
    val pulled: Int = 0,
    val deletedLocal: Int = 0,
    val deletedRemote: Int = 0,
    val conflicts: List<String> = emptyList(),
    val errors: List<String> = emptyList(),
    val headSha: String? = null,
    val syncedAt: Long = 0L,
) {
    val localChanged get() = pulled > 0 || deletedLocal > 0 || conflicts.isNotEmpty()
    val anyChanged get() = pushed > 0 || pulled > 0 || deletedLocal > 0 || deletedRemote > 0 || conflicts.isNotEmpty()

    fun json(): JSONObject = JSONObject()
        .put("pushed", pushed)
        .put("pulled", pulled)
        .put("deletedLocal", deletedLocal)
        .put("deletedRemote", deletedRemote)
        .put("conflicts", JSONArray(conflicts))
        .put("errors", JSONArray(errors))
        .put("localChanged", localChanged)
        .put("changed", anyChanged)
        .put("headSha", headSha ?: "")
        .put("syncedAt", syncedAt)
}

/**
 * Deterministic 3-way bidirectional sync between the phone's single primary local notebook
 * and any CloudVault backend (Self-Hosted Private Vault or GitHub private repo).
 *
 * Never silently overwrites concurrent edits: true conflicts preserve both sides by saving the
 * local copy as `<name>.conflict-<timestamp><ext>` and pulling the remote version into `<name>`.
 */
internal class LocalVaultSync(
    private val root: File,
    private val sourceId: String,
    private val api: CloudVault,
    private val atomicWrite: (File, ByteArray) -> Unit,
    private val atomicRead: (File) -> ByteArray = { it.readBytes() },
    private val clock: () -> Long = { System.currentTimeMillis() },
) {
    private data class LocalDoc(val content: String, val sha: String)
    private data class SyncState(
        val sourceId: String,
        val headSha: String?,
        val lastSyncAt: Long,
        val baseShas: MutableMap<String, String>,
        val remoteShas: MutableMap<String, String>,
        val annotationPaths: MutableSet<String>,
    )

    private val stateFile = File(root, ".circlenote-sync-state.json")
    private val history = NoteHistory(File(root, ".circlenote-history"), atomicWrite, atomicRead)

    private fun loadState(): SyncState {
        if (!stateFile.exists() && !File(stateFile.path + ".bak").exists()) {
            return SyncState(sourceId, null, 0L, mutableMapOf(), mutableMapOf(), mutableSetOf())
        }
        return runCatching {
            val obj = JSONObject(String(atomicRead(stateFile), Charsets.UTF_8))
            val savedSource = obj.optString("sourceId")
            if (savedSource != sourceId) {
                return SyncState(sourceId, null, 0L, mutableMapOf(), mutableMapOf(), mutableSetOf())
            }
            val base = mutableMapOf<String, String>()
            val filesObj = obj.optJSONObject("files")
            if (filesObj != null) {
                for (k in filesObj.keys()) {
                    val sha = filesObj.optJSONObject(k)?.optString("baseSha").orEmpty()
                    if (sha.isNotBlank()) base[k] = sha
                }
            }
            val remote = mutableMapOf<String, String>()
            val remoteObj = obj.optJSONObject("remoteShas")
            if (remoteObj != null) {
                for (k in remoteObj.keys()) {
                    val sha = remoteObj.optString(k)
                    if (sha.isNotBlank()) remote[k] = sha
                }
            }
            val anns = mutableSetOf<String>()
            val annArr = obj.optJSONArray("annotationPaths")
            if (annArr != null) {
                for (i in 0 until annArr.length()) {
                    val p = annArr.optString(i)
                    if (p.isNotBlank()) anns.add(p)
                }
            }
            SyncState(
                sourceId = sourceId,
                headSha = obj.optString("headSha").takeIf { it.isNotBlank() },
                lastSyncAt = obj.optLong("lastSyncAt", 0L),
                baseShas = base,
                remoteShas = remote,
                annotationPaths = anns,
            )
        }.getOrElse {
            SyncState(sourceId, null, 0L, mutableMapOf(), mutableMapOf(), mutableSetOf())
        }
    }

    private fun saveState(state: SyncState) {
        val filesObj = JSONObject()
        for ((path, sha) in state.baseShas.toSortedMap()) {
            filesObj.put(path, JSONObject().put("baseSha", sha))
        }
        val remoteObj = JSONObject()
        for ((path, sha) in state.remoteShas.toSortedMap()) {
            remoteObj.put(path, sha)
        }
        val payload = JSONObject()
            .put("version", 1)
            .put("sourceId", state.sourceId)
            .put("headSha", state.headSha ?: "")
            .put("lastSyncAt", state.lastSyncAt)
            .put("files", filesObj)
            .put("remoteShas", remoteObj)
            .put("annotationPaths", JSONArray(state.annotationPaths.sorted()))
            .toString(2)
        atomicWrite(stateFile, payload.toByteArray(Charsets.UTF_8))
    }

    private fun readEffectiveDoc(rel: String): LocalDoc? {
        val file = File(root, rel)
        if (!file.isFile) return null
        val raw = runCatching { atomicRead(file) }.getOrNull() ?: return null
        if (raw.size > MAX_PROJECT) return null
        val source = String(raw, Charsets.UTF_8)
        val currentId = runCatching { history.list(rel).currentId }.getOrNull()
        val effective = if (currentId != null) {
            runCatching { history.read(rel, currentId).content }.getOrDefault(source)
        } else {
            source
        }
        if (effective.toByteArray(Charsets.UTF_8).size > MAX_PROJECT) return null
        return LocalDoc(effective, blobId(effective))
    }

    private fun scanLocal(): Map<String, LocalDoc> = synchronized(NotebookFiles.lock) {
        if (!root.isDirectory) return emptyMap()
        val docs = mutableMapOf<String, LocalDoc>()
        root.walkTopDown()
            .onEnter { dir -> dir == root || !dir.name.startsWith(".") }
            .filter { it.isFile && !it.name.startsWith(".") }
            .forEach { file ->
                val rel = file.relativeTo(root).invariantSeparatorsPath
                if (!validProject(rel)) return@forEach
                readEffectiveDoc(rel)?.let { docs[rel] = it }
            }
        docs
    }

    private fun applyRemoteToLocal(path: String, fresh: ProjectFile, expectedLocalSha: String): Boolean =
        synchronized(NotebookFiles.lock) {
            val current = readEffectiveDoc(path) ?: return false
            if (current.sha != expectedLocalSha) return false
            if (current.sha == fresh.sha) return true
            val file = File(root, path)
            val rawSource = String(atomicRead(file), Charsets.UTF_8)
            val ext = noteExtension(path)
            val ledger = runCatching { history.list(path) }.getOrNull()
            val currentId = ledger?.currentId
            val reqId = UUID.randomUUID().toString().replace("-", "")
            val savedViaHistory = runCatching {
                history.save(
                    path = path,
                    requestId = reqId,
                    expectedCurrent = currentId,
                    parentId = currentId,
                    content = fresh.html,
                    format = ext,
                    title = "云端同步",
                    provenance = JSONObject().put("kind", "cloud-sync").toString(),
                    sourceContent = rawSource,
                    sourceFormat = ext,
                    replaceSource = { value -> atomicWrite(file, value.toByteArray(Charsets.UTF_8)) },
                )
            }.isSuccess
            if (!savedViaHistory) {
                atomicWrite(file, fresh.html.toByteArray(Charsets.UTF_8))
            }
            true
        }

    private fun createLocal(path: String, content: String): Boolean = synchronized(NotebookFiles.lock) {
        val target = File(root, path)
        if (target.exists()) return false
        NotebookFiles(root).create(path, content)
        true
    }

    private fun deleteLocal(path: String, expectedLocalSha: String): Boolean = synchronized(NotebookFiles.lock) {
        val current = readEffectiveDoc(path) ?: return false
        if (current.sha != expectedLocalSha) return false
        val file = File(root, path)
        val raw = String(atomicRead(file), Charsets.UTF_8)
        NotebookFiles(root).delete(path, raw)
        true
    }

    private fun conflictPathFor(path: String, taken: Set<String>): String {
        val ext = noteExtension(path)
        val stem = path.removeSuffix(ext)
        val fmt = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        val stamp = fmt.format(Date(clock()))
        var candidate = "$stem.conflict-$stamp$ext"
        var n = 2
        while (candidate in taken || File(root, candidate).exists()) {
            candidate = "$stem.conflict-$stamp-${n++}$ext"
        }
        return candidate
    }

    fun hasKnownAnnotations(path: String): Boolean {
        val state = loadState()
        if (state.headSha == null) return true
        return path in state.annotationPaths
    }

    fun recordAnnotationPresence(path: String, present: Boolean) {
        val state = loadState()
        if (present) state.annotationPaths.add(path) else state.annotationPaths.remove(path)
        saveState(state)
    }

    fun sync(force: Boolean = false): SyncReport {
        root.mkdirs()
        val state = loadState()
        val snapshot = api.syncIndex(if (force) null else state.headSha)
        if (snapshot.changed) {
            state.remoteShas.clear()
            for (entry in snapshot.entries) state.remoteShas[entry.path] = entry.sha
            state.annotationPaths.clear()
            state.annotationPaths.addAll(snapshot.annotationPaths)
        }
        var headSha = snapshot.headSha ?: state.headSha
        val localDocs = scanLocal()
        val allPaths = (localDocs.keys + state.remoteShas.keys + state.baseShas.keys).sorted()

        var pushed = 0
        var pulled = 0
        var deletedLocal = 0
        var deletedRemote = 0
        val conflicts = mutableListOf<String>()
        val errors = mutableListOf<String>()
        val taken = (localDocs.keys + state.remoteShas.keys).toMutableSet()

        fun handleConflict(path: String, local: LocalDoc) {
            val fresh = api.read(path)
            if (fresh.sha == local.sha) {
                state.baseShas[path] = local.sha
                state.remoteShas[path] = local.sha
                return
            }
            val copyPath = conflictPathFor(path, taken)
            taken.add(copyPath)
            createLocal(copyPath, local.content)
            val savedCopy = api.create(ProjectFile(copyPath, local.content))
            state.baseShas[copyPath] = savedCopy.sha
            state.remoteShas[copyPath] = savedCopy.sha
            if (applyRemoteToLocal(path, fresh, local.sha)) {
                state.baseShas[path] = fresh.sha
                state.remoteShas[path] = fresh.sha
            }
            conflicts.add(copyPath)
            headSha = null
        }

        for (path in allPaths) {
            val local = localDocs[path]
            val remoteSha = state.remoteShas[path]
            val baseSha = state.baseShas[path]
            try {
                when {
                    local != null && remoteSha != null -> {
                        when {
                            local.sha == remoteSha -> {
                                state.baseShas[path] = local.sha
                            }
                            baseSha != null && remoteSha == baseSha -> {
                                try {
                                    val saved = api.update(ProjectFile(path, local.content), remoteSha)
                                    state.baseShas[path] = saved.sha
                                    state.remoteShas[path] = saved.sha
                                    pushed++
                                    headSha = null
                                } catch (_: ProjectConflict) {
                                    handleConflict(path, local)
                                }
                            }
                            baseSha != null && local.sha == baseSha -> {
                                val fresh = api.read(path)
                                if (applyRemoteToLocal(path, fresh, local.sha)) {
                                    state.baseShas[path] = fresh.sha
                                    state.remoteShas[path] = fresh.sha
                                    pulled++
                                }
                            }
                            else -> handleConflict(path, local)
                        }
                    }
                    local != null && remoteSha == null -> {
                        if (baseSha == null || local.sha != baseSha) {
                            val saved = try {
                                api.create(ProjectFile(path, local.content))
                            } catch (_: ProjectConflict) {
                                handleConflict(path, local)
                                continue
                            }
                            state.baseShas[path] = saved.sha
                            state.remoteShas[path] = saved.sha
                            pushed++
                            headSha = null
                        } else {
                            if (deleteLocal(path, local.sha)) {
                                state.baseShas.remove(path)
                                deletedLocal++
                            }
                        }
                    }
                    local == null && remoteSha != null -> {
                        if (baseSha == null || remoteSha != baseSha) {
                            val fresh = api.read(path)
                            if (createLocal(path, fresh.html)) {
                                state.baseShas[path] = fresh.sha
                                state.remoteShas[path] = fresh.sha
                                pulled++
                            }
                        } else {
                            try {
                                api.delete(path, remoteSha)
                                state.baseShas.remove(path)
                                state.remoteShas.remove(path)
                                deletedRemote++
                                headSha = null
                            } catch (_: ProjectConflict) {
                                val fresh = api.read(path)
                                if (createLocal(path, fresh.html)) {
                                    state.baseShas[path] = fresh.sha
                                    state.remoteShas[path] = fresh.sha
                                    pulled++
                                }
                            }
                        }
                    }
                    else -> {
                        state.baseShas.remove(path)
                    }
                }
            } catch (e: Exception) {
                errors.add("$path: ${e.message ?: "同步失败"}")
            }
        }

        val now = clock()
        val nextState = state.copy(headSha = headSha, lastSyncAt = now)
        saveState(nextState)
        return SyncReport(
            pushed = pushed,
            pulled = pulled,
            deletedLocal = deletedLocal,
            deletedRemote = deletedRemote,
            conflicts = conflicts,
            errors = errors,
            headSha = headSha,
            syncedAt = now,
        )
    }
}
