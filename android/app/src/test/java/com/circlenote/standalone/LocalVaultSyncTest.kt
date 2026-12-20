package com.circlenote.standalone

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class LocalVaultSyncTest {
    @get:Rule
    val tmp = TemporaryFolder()

    private class FakeCloudVault(initial: Map<String, String> = emptyMap()) : CloudVault {
        val files = initial.toMutableMap()
        var revision = 1
        var indexCalls = 0
        var readCalls = 0
        var annotationPaths = mutableSetOf<String>()

        val head: String get() = "rev-$revision"

        fun remotePut(path: String, content: String) {
            files[path] = content
            revision++
        }

        fun remoteDelete(path: String) {
            files.remove(path)
            revision++
        }

        override fun syncIndex(knownHeadSha: String?): ProjectIndexSnapshot {
            indexCalls++
            if (knownHeadSha == head) {
                return ProjectIndexSnapshot(headSha = head, changed = false, entries = emptyList())
            }
            val entries = files.entries.sortedBy { it.key }.map { (k, v) ->
                ProjectIndexEntry(k, blobId(v), v.toByteArray(Charsets.UTF_8).size.toLong())
            }
            return ProjectIndexSnapshot(headSha = head, changed = true, entries = entries, annotationPaths = annotationPaths.toSet())
        }

        override fun read(name: String): ProjectFile {
            readCalls++
            val content = files[name] ?: throw ProjectNotFound("not found: $name")
            return ProjectFile(name, content)
        }

        override fun create(draft: ProjectFile): ProjectFile {
            if (draft.name in files) throw ProjectConflict("already exists: ${draft.name}")
            files[draft.name] = draft.html
            revision++
            return draft
        }

        override fun update(draft: ProjectFile, base: String): ProjectFile {
            val current = files[draft.name] ?: throw ProjectNotFound("not found: ${draft.name}")
            if (blobId(current) != base) throw ProjectConflict("sha mismatch: ${draft.name}")
            files[draft.name] = draft.html
            revision++
            return draft
        }

        override fun delete(name: String, expectedSha: String): String {
            val current = files[name] ?: throw ProjectNotFound("not found: $name")
            if (blobId(current) != expectedSha) throw ProjectConflict("sha mismatch on delete: $name")
            files.remove(name)
            revision++
            return head
        }

        override fun readAnnotations(name: String) = AnnotationSnapshot(null, 0, JSONArray())

        override fun writeAnnotations(name: String, changes: JSONArray, importLegacy: Boolean) =
            AnnotationSnapshot(null, 0, JSONArray())
    }

    private fun atomicWrite(file: File, bytes: ByteArray) {
        file.parentFile?.mkdirs()
        file.writeBytes(bytes)
    }

    private fun makeSync(
        root: File,
        api: FakeCloudVault,
        sourceId: String = "vault-primary",
        nowMs: () -> Long = { 1797757200000L }, // 2026-12-20T09:00:00Z
    ) = LocalVaultSync(
        root = root,
        sourceId = sourceId,
        api = api,
        atomicWrite = ::atomicWrite,
        atomicRead = { it.readBytes() },
        clock = nowMs,
    )

    @Test
    fun localCreatePushesToCloudAndSecondSyncIsNoop() {
        val root = tmp.newFolder("notebook")
        File(root, "inbox/todo.md").apply {
            parentFile?.mkdirs()
            writeText("# Todo\n- Buy milk\n")
        }
        val api = FakeCloudVault()
        val sync = makeSync(root, api)

        val first = sync.sync()
        assertEquals(1, first.pushed)
        assertEquals(0, first.pulled)
        assertTrue(first.errors.isEmpty())
        assertEquals("# Todo\n- Buy milk\n", api.files["inbox/todo.md"])

        val readsBefore = api.readCalls
        val second = sync.sync()
        assertEquals(0, second.pushed)
        assertEquals(0, second.pulled)
        assertFalse(second.anyChanged)
        assertEquals(readsBefore, api.readCalls)

        // Third sync after headSha is recorded short-circuits remote tree
        val third = sync.sync()
        assertFalse(third.anyChanged)
        assertEquals(readsBefore, api.readCalls)
    }

    @Test
    fun remoteCreatePullsIntoLocalNotebook() {
        val root = tmp.newFolder("notebook")
        val api = FakeCloudVault(mapOf("daily/2026-12-20.md" to "# Morning\nSunny.\n"))
        val sync = makeSync(root, api)

        val report = sync.sync()
        assertEquals(0, report.pushed)
        assertEquals(1, report.pulled)
        assertTrue(report.localChanged)
        assertEquals("# Morning\nSunny.\n", File(root, "daily/2026-12-20.md").readText())
    }

    @Test
    fun localEditViaRawFileAndNoteHistoryPushesToCloud() {
        val root = tmp.newFolder("notebook")
        val md = File(root, "plan.md").apply { writeText("# Plan v1\n") }
        val html = File(root, "doc.html").apply { writeText("<article><p>v1</p></article>") }
        val api = FakeCloudVault()
        val sync = makeSync(root, api)

        sync.sync()
        assertEquals("# Plan v1\n", api.files["plan.md"])
        assertEquals("<article><p>v1</p></article>", api.files["doc.html"])

        // Raw file edit
        md.writeText("# Plan v2\n- Step 1\n")

        // History-backed edit (without overwriting raw disk file, as artifactSave does)
        val history = NoteHistory(File(root, ".circlenote-history"), ::atomicWrite, { it.readBytes() })
        history.save(
            path = "doc.html",
            requestId = "0123456789abcdef0123456789abcdef",
            expectedCurrent = null,
            parentId = null,
            content = "<article><p>v2 from editor</p></article>",
            format = ".html",
            title = "手动编辑",
            provenance = JSONObject().put("kind", "manual").toString(),
            sourceContent = html.readText(),
            sourceFormat = ".html",
        )

        val report = sync.sync()
        assertEquals(2, report.pushed)
        assertEquals(0, report.pulled)
        assertTrue(report.conflicts.isEmpty())
        assertEquals("# Plan v2\n- Step 1\n", api.files["plan.md"])
        assertEquals("<article><p>v2 from editor</p></article>", api.files["doc.html"])
    }

    @Test
    fun remoteEditPullsLocallyAndRecordsSyncHistoryVersion() {
        val root = tmp.newFolder("notebook")
        val file = File(root, "notes/idea.md").apply {
            parentFile?.mkdirs()
            writeText("# Idea\nOriginal\n")
        }
        val api = FakeCloudVault()
        val sync = makeSync(root, api)
        sync.sync()

        api.remotePut("notes/idea.md", "# Idea\nUpdated on Mac by Agent\n")

        val report = sync.sync()
        assertEquals(0, report.pushed)
        assertEquals(1, report.pulled)
        assertTrue(report.localChanged)
        assertEquals("# Idea\nUpdated on Mac by Agent\n", file.readText())

        val history = NoteHistory(File(root, ".circlenote-history"), ::atomicWrite, { it.readBytes() })
        val ledger = history.list("notes/idea.md")
        val currentId = ledger.currentId
        assertTrue(currentId != null)
        assertEquals("# Idea\nUpdated on Mac by Agent\n", history.read("notes/idea.md", currentId!!).content)
        assertTrue(ledger.versions.any { it.title == "云端同步" })
    }

    @Test
    fun localDeleteRemovesUnchangedRemoteButPreservesRemoteEdit() {
        val root = tmp.newFolder("notebook")
        val a = File(root, "a.md").apply { writeText("# A\n") }
        val b = File(root, "b.md").apply { writeText("# B\n") }
        val api = FakeCloudVault()
        val sync = makeSync(root, api)
        sync.sync()

        // Delete both locally; remotely edit b.md
        assertTrue(a.delete())
        assertTrue(b.delete())
        api.remotePut("b.md", "# B edited on PC\n")

        val report = sync.sync()
        assertEquals(1, report.deletedRemote)
        assertEquals(1, report.pulled)
        assertFalse("a.md" in api.files)
        assertEquals("# B edited on PC\n", b.readText())
        assertEquals("# B edited on PC\n", api.files["b.md"])
    }

    @Test
    fun remoteDeleteTrashesUnchangedLocalButPreservesLocalEdit() {
        val root = tmp.newFolder("notebook")
        val a = File(root, "a.md").apply { writeText("# A\n") }
        val b = File(root, "b.md").apply { writeText("# B\n") }
        val api = FakeCloudVault()
        val sync = makeSync(root, api)
        sync.sync()

        // Delete both remotely; locally edit b.md
        api.remoteDelete("a.md")
        api.remoteDelete("b.md")
        b.writeText("# B edited offline on phone\n")

        val report = sync.sync()
        assertEquals(1, report.deletedLocal)
        assertEquals(1, report.pushed)
        assertFalse(a.exists())
        val trashDir = File(root, ".circlenote-trash")
        assertTrue(trashDir.isDirectory && (trashDir.listFiles()?.isNotEmpty() == true))
        assertEquals("# B edited offline on phone\n", api.files["b.md"])
        assertEquals("# B edited offline on phone\n", b.readText())
    }

    @Test
    fun concurrentOfflineEditsPreserveBothSidesViaConflictCopy() {
        val root = tmp.newFolder("notebook")
        val note = File(root, "meeting.md").apply { writeText("# Meeting\nBase\n") }
        val api = FakeCloudVault()
        val sync = makeSync(root, api)
        sync.sync()

        // Offline phone edit AND remote PC edit
        note.writeText("# Meeting\nPhone offline edit\n")
        api.remotePut("meeting.md", "# Meeting\nPC online edit\n")

        val report = sync.sync()
        assertEquals(1, report.conflicts.size)
        val conflictPath = report.conflicts.first()
        assertTrue(conflictPath.startsWith("meeting.conflict-"))
        assertTrue(conflictPath.endsWith(".md"))

        // Original path holds remote version; conflict copy holds phone version on both sides
        assertEquals("# Meeting\nPC online edit\n", note.readText())
        assertEquals("# Meeting\nPC online edit\n", api.files["meeting.md"])
        assertEquals("# Meeting\nPhone offline edit\n", File(root, conflictPath).readText())
        assertEquals("# Meeting\nPhone offline edit\n", api.files[conflictPath])

        // Subsequent sync is clean and does not duplicate conflict copies
        val next = sync.sync()
        assertFalse(next.anyChanged)
        assertTrue(next.conflicts.isEmpty())
    }

    @Test
    fun firstBindMergesDistinctFilesAndKeepsConflictCopyOnDivergentSameName() {
        val root = tmp.newFolder("notebook")
        File(root, "local-only.md").writeText("# Local\n")
        File(root, "shared.md").writeText("# Shared (phone)\n")
        val api = FakeCloudVault(
            mapOf(
                "cloud-only.md" to "# Cloud\n",
                "shared.md" to "# Shared (cloud)\n",
            ),
        )
        val sync = makeSync(root, api)

        val report = sync.sync()
        assertEquals(1, report.pushed)
        assertEquals(1, report.pulled)
        assertEquals(1, report.conflicts.size)
        assertEquals("# Local\n", api.files["local-only.md"])
        assertEquals("# Cloud\n", File(root, "cloud-only.md").readText())
        assertEquals("# Shared (cloud)\n", File(root, "shared.md").readText())
        val copy = report.conflicts.first()
        assertEquals("# Shared (phone)\n", File(root, copy).readText())
        assertEquals("# Shared (phone)\n", api.files[copy])
    }

    @Test
    fun switchingSourceIdResetsBaselineAndPushesExistingLocalNotes() {
        val root = tmp.newFolder("notebook")
        File(root, "journal.md").writeText("# Day 1\n")
        val apiA = FakeCloudVault()
        makeSync(root, apiA, sourceId = "source-a").sync()
        assertEquals("# Day 1\n", apiA.files["journal.md"])

        // User switches cloud backend to a brand-new empty vault (source-b)
        val apiB = FakeCloudVault()
        val report = makeSync(root, apiB, sourceId = "source-b").sync()
        assertEquals(1, report.pushed)
        assertEquals(0, report.deletedLocal)
        assertEquals("# Day 1\n", apiB.files["journal.md"])
        assertTrue(File(root, "journal.md").exists())
    }
}
