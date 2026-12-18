package com.circlenote.standalone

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
            JSONObject().put("type","file").put("path","projects/$name")
                .put("encoding","base64").put("sha",remote.sha)
                .put("content", Base64.getEncoder().encodeToString(remote.html.toByteArray())).toString()
        } else {
            val body = JSONObject(data)
            assertEquals(before.sha, body.getString("sha"))
            assertEquals("main", body.getString("branch"))
            assertEquals(after.html, String(Base64.getDecoder().decode(body.getString("content"))))
            remote = if (drift) before else after
            JSONObject().put("content",JSONObject().put("sha",after.sha))
                .put("commit",JSONObject().put("sha","committed")).toString()
        }
    }, { Base64.getEncoder().encodeToString(it) }, { Base64.getDecoder().decode(it) })

    @Test fun readSaveAndReadBack() {
        assertEquals(after, cloud.update(after, before.sha))
        assertEquals(listOf("/%E6%96%87%20%E6%A1%A3.html?ref=main","/%E6%96%87%20%E6%A1%A3.html","/%E6%96%87%20%E6%A1%A3.html?ref=main"), calls)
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
        for (s in listOf(".x.html","../x.html","x.html?ref=a","a%2Fb.html","x.txt","a\\x.html")) assertFalse(validProject(s))
        assertThrows(ProjectFailure::class.java) { ProjectFile(name,"wrong",before.sha) }
        assertThrows(ProjectFailure::class.java) { ProjectFile(name,"啊".repeat(400000)) }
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
                {"type":"file","name":"two.md","path":"pages/two.md"}]""",
            "/QA%20docs?ref=topic%2Fdocs" to """[{"type":"file","name":"one.html","path":"pages/QA docs/one.html"}]""",
            "/QA%20docs/one.html?ref=topic%2Fdocs" to JSONObject().put("type","file")
                .put("path","pages/QA docs/one.html").put("encoding","base64").put("sha",before.sha)
                .put("content",Base64.getEncoder().encodeToString(before.html.toByteArray())).toString()
        )
        val api = ProjectCloud({ path, body -> assertNull(body); entries.getValue(path) },
            { Base64.getEncoder().encodeToString(it) }, { Base64.getDecoder().decode(it) }, project)
        assertEquals(listOf("QA docs/one.html","one.html"), api.list())
        assertEquals(before.html, api.read("QA docs/one.html").html)
        assertThrows(IllegalArgumentException::class.java) { api.read("QA docs/../one.html") }
    }

    @Test fun publishNestedHtmlTargetsCorrectBranchAndPreservesOtherFields() {
        val source = ProjectSource("sample/notes", "docs/mobile", "papers")
        val file = "notes/one.html"
        val html = """<script id="source" type="application/json">{"md":"one one","rows":[1]}</script><script>run()</script>"""
        var stored = ProjectFile(file, html)
        val draft = ProjectFile(file, html.replace("one one","one two"))
        var writes = 0
        val api = ProjectCloud({ path, data ->
            if (data == null) {
                assertEquals("/notes/one.html?ref=docs%2Fmobile",path)
                JSONObject().put("type","file").put("path","papers/$file").put("encoding","base64")
                    .put("sha",stored.sha).put("content",Base64.getEncoder().encodeToString(stored.html.toByteArray())).toString()
            } else {
                assertEquals("/notes/one.html",path)
                val body = JSONObject(data)
                assertEquals(stored.sha,body.getString("sha"))
                assertEquals("docs/mobile",body.getString("branch"))
                stored = ProjectFile(file,String(Base64.getDecoder().decode(body.getString("content"))))
                writes++
                JSONObject().put("content",JSONObject().put("sha",stored.sha))
                    .put("commit",JSONObject().put("sha","verified")).toString()
            }
        }, { Base64.getEncoder().encodeToString(it) }, { Base64.getDecoder().decode(it) }, source)
        val base = stored.sha
        assertEquals(draft,api.update(draft,base))
        assertEquals(draft,api.update(draft,base))
        assertThrows(ProjectFailure::class.java) { api.update(ProjectFile(file,html),base) }
        assertEquals(1,writes)
    }
}
