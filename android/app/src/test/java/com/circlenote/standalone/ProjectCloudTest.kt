package com.circlenote.standalone

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.Base64

class ProjectCloudTest {
    private val name = "文 档.html"
    private val before = ProjectFile(name, "<p>原文</p>")
    private val after = ProjectFile(name, "<p>改后</p>")
    private val calls = mutableListOf<String>()
    private var remote = before
    private var drift = false
    private val cloud = ProjectCloud({ path, data ->
        calls.add(path)
        if (data == null) {
            JSONObject().put("type", "file").put("path", "projects/$name")
                .put("encoding", "base64").put("sha", remote.sha)
                .put("content", Base64.getEncoder().encodeToString(remote.html.toByteArray())).toString()
        } else {
            val body = JSONObject(data)
            assertEquals(before.sha, body.getString("sha"))
            assertEquals("main", body.getString("branch"))
            assertEquals(after.html, String(Base64.getDecoder().decode(body.getString("content"))))
            remote = if (drift) before else after
            JSONObject().put("content", JSONObject().put("sha", after.sha))
                .put("commit", JSONObject().put("sha", "committed")).toString()
        }
    }, { Base64.getEncoder().encodeToString(it) }, { Base64.getDecoder().decode(it) })

    @Test fun readSaveAndReadBack() {
        assertEquals(after, cloud.update(after, before.sha))
        assertEquals(listOf("/%E6%96%87%20%E6%A1%A3.html?ref=main", "/%E6%96%87%20%E6%A1%A3.html", "/%E6%96%87%20%E6%A1%A3.html?ref=main"), calls)
    }
    @Test fun staleDraftNeverOverwrites() {
        assertThrows(ProjectFailure::class.java) { cloud.update(after, "old") }
        assertEquals(1, calls.size)
        assertEquals(before, remote)
    }
    @Test fun lostResponseDoesNotDoubleCommit() {
        remote = after
        assertEquals(after, cloud.update(after, before.sha))
        assertEquals(1, calls.size)
    }
    @Test fun putAloneIsInsufficient() {
        drift = true
        assertThrows(ProjectFailure::class.java) { cloud.update(after, before.sha) }
        assertEquals(3, calls.size)
    }
    @Test fun pathsAndIntegrity() {
        for (s in listOf("note.md", "daily/2026-12-20.markdown", "log.txt", "a/b.HTML")) assertTrue(validProject(s))
        for (s in listOf(".x.html", ".md", ".circlenote/annotations/a.md.json", "../x.html", "x.html?ref=a", "a%2Fb.html", "x.png", "x.json", "a\\x.html")) assertFalse(validProject(s))
        assertThrows(ProjectFailure::class.java) { ProjectFile(name, "wrong", before.sha) }
        assertThrows(ProjectFailure::class.java) { ProjectFile(name, "啊".repeat(400000)) }
        assertEquals("", ProjectFile("empty.md", "").html)
    }
    @Test fun markdownRoundTripLeavesRestIntact() {
        val page = """<script id="source" type="application/json">{"md":"one","rows":[2]}</script><b>body</b>"""
        val text = "新内容\n</script><script>oops()"
        val changed = ProjectText.withMarkdown(page, text)
        assertEquals(text, ProjectText.markdown(changed))
        assertTrue(changed.contains("\"rows\":[2]"))
        assertTrue(changed.endsWith("</script><b>body</b>"))
        assertFalse(changed.contains("</script><script>"))
    }

    @Test fun scopeIsBoundToRepoBranchAndDirectory() {
        val initial = ProjectSource()
        assertEquals(initial.id, initial.copy(label = "新名字", repo = initial.repo.uppercase()).id)
        assertEquals(initial, ProjectSource.parse(initial.json()))
        assertNotEquals(initial.id, initial.copy(folder = "").id)
        assertNotEquals(initial.id, initial.copy(branch = "test").id)
        assertNotEquals(initial.id, initial.copy(repo = "other/sample").id)
        for (folder in listOf("../x", "a/../b", "a//b", ".git", "a#b", "/absolute", "a%2fb")) {
            assertThrows(IllegalArgumentException::class.java) { initial.copy(folder = folder) }
            assertFalse(validProject("$folder/test.html"))
        }
        assertThrows(IllegalArgumentException::class.java) { initial.copy(repo = "user/dir/other") }
    }

    @Test fun scopedNestedDirectoryAndFileSelection() {
        val project = ProjectSource("sample/notes", "topic/docs", "pages")
        val entries = mapOf(
            "?ref=topic%2Fdocs" to """[
                {"type":"dir","name":"QA docs","path":"pages/QA docs"},
                {"type":"file","name":"one.html","path":"pages/one.html"},
                {"type":"file","name":"bad.html","path":"other/bad.html"},
                {"type":"file","name":"large.html","path":"pages/large.html","size":1000001},
                {"type":"file","name":"two.md","path":"pages/two.md"},
                {"type":"file","name":"three.txt","path":"pages/three.txt"},
                {"type":"file","name":"image.png","path":"pages/image.png"}]""",
            "/QA%20docs?ref=topic%2Fdocs" to """[{"type":"file","name":"one.html","path":"pages/QA docs/one.html"}]""",
            "/QA%20docs/one.html?ref=topic%2Fdocs" to JSONObject().put("type", "file")
                .put("path", "pages/QA docs/one.html").put("encoding", "base64").put("sha", before.sha)
                .put("content", Base64.getEncoder().encodeToString(before.html.toByteArray())).toString()
        )
        val api = ProjectCloud({ path, body -> assertNull(body); entries.getValue(path) },
            { Base64.getEncoder().encodeToString(it) }, { Base64.getDecoder().decode(it) }, project)
        assertEquals(listOf("QA docs/one.html", "one.html", "three.txt", "two.md"), api.list())
        assertEquals(before.html, api.read("QA docs/one.html").html)
        assertThrows(IllegalArgumentException::class.java) { api.read("QA docs/../one.html") }
    }

    @Test fun gitTreeIncrementalSyncAndAnnotationIndex() {
        val source = ProjectSource("sample/vault", "main", "")
        var treeCalls = 0
        val head = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
        val api = ProjectCloud(
            api = { method, repoPath, body ->
                assertEquals("GET", method)
                assertNull(body)
                when (repoPath) {
                    "/git/ref/heads/main" -> JSONObject().put("object", JSONObject().put("sha", head)).toString()
                    "/git/trees/$head?recursive=1" -> {
                        treeCalls++
                        JSONObject().put("truncated", false).put("tree", JSONArray()
                            .put(JSONObject().put("type", "blob").put("path", "daily/today.md").put("sha", "1111").put("size", 42))
                            .put(JSONObject().put("type", "blob").put("path", "notes.txt").put("sha", "2222").put("size", 10))
                            .put(JSONObject().put("type", "blob").put("path", "assets/pic.png").put("sha", "3333").put("size", 500))
                            .put(JSONObject().put("type", "blob").put("path", ".circlenote/annotations/daily/today.md.json").put("sha", "4444").put("size", 120))
                            .put(JSONObject().put("type", "blob").put("path", "huge.md").put("sha", "5555").put("size", 1_000_001))
                        ).toString()
                    }
                    else -> error("Unexpected $repoPath")
                }
            },
            encode = { Base64.getEncoder().encodeToString(it) },
            decode = { Base64.getDecoder().decode(it) },
            source = source,
        )
        val first = api.syncIndex(null)
        assertTrue(first.changed)
        assertEquals(head, first.headSha)
        assertEquals(listOf("daily/today.md", "notes.txt"), first.entries.map { it.path })
        assertEquals(setOf("daily/today.md"), first.annotationPaths)
        assertEquals(1, treeCalls)

        val second = api.syncIndex(head)
        assertFalse(second.changed)
        assertEquals(head, second.headSha)
        assertEquals(1, treeCalls)
    }

    @Test fun createAndDeleteMarkdownFileWithShaVerification() {
        val source = ProjectSource("sample/vault", "main", "notes")
        val files = mutableMapOf<String, String>()
        val api = ProjectCloud(
            api = { method, repoPath, body ->
                when (method) {
                    "GET" -> {
                        val rel = repoPath.removePrefix("/contents/notes/").substringBefore("?ref=")
                        val content = files[rel] ?: throw ProjectNotFound("missing")
                        JSONObject().put("type", "file").put("path", "notes/$rel")
                            .put("encoding", "base64").put("sha", blobId(content))
                            .put("content", Base64.getEncoder().encodeToString(content.toByteArray())).toString()
                    }
                    "PUT" -> {
                        val rel = repoPath.removePrefix("/contents/notes/")
                        val json = JSONObject(body!!)
                        if (files.containsKey(rel) && !json.has("sha")) throw ProjectConflict("exists")
                        val content = String(Base64.getDecoder().decode(json.getString("content")))
                        files[rel] = content
                        JSONObject().put("content", JSONObject().put("sha", blobId(content)))
                            .put("commit", JSONObject().put("sha", "c1")).toString()
                    }
                    "DELETE" -> {
                        val rel = repoPath.removePrefix("/contents/notes/")
                        val json = JSONObject(body!!)
                        val cur = files[rel] ?: throw ProjectNotFound("missing")
                        if (blobId(cur) != json.getString("sha")) throw ProjectConflict("stale")
                        files.remove(rel)
                        JSONObject().put("commit", JSONObject().put("sha", "c2")).toString()
                    }
                    else -> error(method)
                }
            },
            encode = { Base64.getEncoder().encodeToString(it) },
            decode = { Base64.getDecoder().decode(it) },
            source = source,
        )
        val created = api.create(ProjectFile("idea.md", "# 灵感\n"))
        assertEquals("# 灵感\n", created.html)
        assertThrows(ProjectConflict::class.java) { api.create(ProjectFile("idea.md", "# 重复\n")) }
        assertThrows(ProjectConflict::class.java) { api.delete("idea.md", "wrong-sha") }
        assertEquals("c2", api.delete("idea.md", created.sha))
        assertFalse(files.containsKey("idea.md"))
    }

    @Test fun sidecarAnnotationsCreateMergeAndCleanup() {
        val source = ProjectSource("sample/vault", "main", "")
        var sidecar: String? = null
        var writes = 0
        var deletes = 0
        val api = ProjectCloud(
            api = { method, repoPath, body ->
                assertTrue(repoPath.startsWith("/contents/.circlenote/annotations/doc.md.json"))
                when (method) {
                    "GET" -> {
                        val content = sidecar ?: throw ProjectNotFound("no sidecar")
                        JSONObject().put("type", "file").put("path", ".circlenote/annotations/doc.md.json")
                            .put("encoding", "base64").put("sha", blobId(content))
                            .put("content", Base64.getEncoder().encodeToString(content.toByteArray())).toString()
                    }
                    "PUT" -> {
                        val json = JSONObject(body!!)
                        if (sidecar != null) assertEquals(blobId(sidecar!!), json.getString("sha"))
                        sidecar = String(Base64.getDecoder().decode(json.getString("content")))
                        writes++
                        JSONObject().put("content", JSONObject().put("sha", blobId(sidecar!!)))
                            .put("commit", JSONObject().put("sha", "a$writes")).toString()
                    }
                    "DELETE" -> {
                        val json = JSONObject(body!!)
                        assertEquals(blobId(sidecar!!), json.getString("sha"))
                        sidecar = null
                        deletes++
                        JSONObject().put("commit", JSONObject().put("sha", "d$deletes")).toString()
                    }
                    else -> error(method)
                }
            },
            encode = { Base64.getEncoder().encodeToString(it) },
            decode = { Base64.getDecoder().decode(it) },
            source = source,
        )

        val empty = api.readAnnotations("doc.md")
        assertNull(empty.sha)
        assertEquals(0, empty.annotations.length())

        val cardA = JSONObject().put("id", "a1").put("quote", "原文A").put("text", "批注A").put("created", "2026-12-20T00:00:00Z")
        val added = api.writeAnnotations("doc.md", JSONArray().put(JSONObject().put("id", "a1").put("value", cardA)))
        assertEquals(1, writes)
        assertEquals(1, added.annotations.length())

        // No-op write should not create an extra Git commit.
        api.writeAnnotations("doc.md", JSONArray().put(JSONObject().put("id", "a1").put("value", cardA)))
        assertEquals(1, writes)

        // Legacy import keeps existing cardA intact while adding cardB.
        val cardB = JSONObject().put("id", "b2").put("quote", "原文B").put("text", "批注B").put("created", "2026-12-20T00:01:00Z")
        val merged = api.writeAnnotations(
            "doc.md",
            JSONArray()
                .put(JSONObject().put("id", "a1").put("value", JSONObject(cardA.toString()).put("text", "旧文本")))
                .put(JSONObject().put("id", "b2").put("value", cardB)),
            importLegacy = true,
        )
        assertEquals(2, merged.annotations.length())
        assertEquals("批注A", merged.annotations.getJSONObject(0).getString("text"))
        assertEquals("批注B", merged.annotations.getJSONObject(1).getString("text"))

        // Deleting all cards deletes the sidecar file cleanly.
        val cleared = api.writeAnnotations(
            "doc.md",
            JSONArray()
                .put(JSONObject().put("id", "a1").put("value", JSONObject.NULL))
                .put(JSONObject().put("id", "b2").put("value", JSONObject.NULL)),
        )
        assertEquals(0, cleared.annotations.length())
        assertNull(sidecar)
        assertEquals(1, deletes)
    }

    @Test fun publishNestedHtmlTargetsCorrectBranchAndPreservesOtherFields() {
        val source = ProjectSource("sample/notes", "docs/mobile", "papers")
        val file = "notes/one.html"
        val html = """<script id="source" type="application/json">{"md":"one one","rows":[1]}</script><script>run()</script>"""
        var stored = ProjectFile(file, html)
        val draft = ProjectFile(file, html.replace("one one", "one two"))
        var writes = 0
        val api = ProjectCloud({ path, data ->
            if (data == null) {
                assertEquals("/notes/one.html?ref=docs%2Fmobile", path)
                JSONObject().put("type", "file").put("path", "papers/$file").put("encoding", "base64")
                    .put("sha", stored.sha).put("content", Base64.getEncoder().encodeToString(stored.html.toByteArray())).toString()
            } else {
                assertEquals("/notes/one.html", path)
                val body = JSONObject(data)
                assertEquals(stored.sha, body.getString("sha"))
                assertEquals("docs/mobile", body.getString("branch"))
                stored = ProjectFile(file, String(Base64.getDecoder().decode(body.getString("content"))))
                writes++
                JSONObject().put("content", JSONObject().put("sha", stored.sha))
                    .put("commit", JSONObject().put("sha", "verified")).toString()
            }
        }, { Base64.getEncoder().encodeToString(it) }, { Base64.getDecoder().decode(it) }, source)
        val base = stored.sha
        assertEquals(draft, api.update(draft, base))
        assertEquals(draft, api.update(draft, base))
        assertThrows(ProjectFailure::class.java) { api.update(ProjectFile(file, html), base) }
        assertEquals(1, writes)
    }

    @Test fun autoPublishDraftGuardsHtmlIntegrity() {
        assertTrue(canAutoPublishDraft("projects/YOYOCall.html", "<html><body>ok</body></html>", "<html><body>old</body></html>"))
        assertFalse(canAutoPublishDraft("projects/YOYOCall.html", "   ", "<html><body>old</body></html>"))
        val embedded = """<script id="source" type="application/json">{"md":"# 标题"}</script>"""
        assertTrue(canAutoPublishDraft("projects/page.html", embedded.replace("标题", "新标题"), embedded))
        assertFalse(canAutoPublishDraft("projects/page.html", embedded.replace("{\"md\"", "{{\"md\""), embedded))
        assertTrue(canAutoPublishDraft("notes/empty.md", "", "# old"))
    }
}
