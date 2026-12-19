package com.circlenote.standalone

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files

class PhoneProtocolTest {
    private fun req(name: String, args: JSONObject = JSONObject()) =
        JSONObject().put("tool", name).put("args", args)

    @Test fun pythonClientInteropAndReplayRejection() {
        val p = PhoneProtocol("A".repeat(26))
        assertEquals("3ff1cdb578ae5ed72a64a2372806b2d7d88a805e01ed4e8412b6f62f73d1ad58", p.channel)
        val frame = JSONObject().put("id", "a".repeat(32)).put("box",
            "WKwLt3plTqLzvGvpe4FpRfGk/IIhvVeI07txwrc7p9bplZYRTcaTVzf+o9S8HxmdMSky4BI5WqpTtsY=")
        assertEquals("note_stats", p.receive(frame).second.getString("tool"))
        assertTrue(runCatching { p.receive(frame) }.isFailure)
        frame.put("id", "b".repeat(32))
        assertTrue(runCatching { p.receive(frame) }.isFailure)
        assertTrue(runCatching { PhoneProtocol().receive(frame) }.isFailure)
    }

    @Test fun versionsAndPermissions() {
        val base = Files.createTempDirectory("bridge").toFile()
        try {
            val root = File(base, "CircleNote").apply { mkdir() }
            val file = File(root, "example.md").apply { writeText("sample-0") }
            val n = PhoneNote(base, "CircleNote", file.name)
            fun read() = n.current().run(req("read_note")).getString("text")
            assertEquals("sample-0", read())
            val history = NoteHistory(File(root,".circlenote-history"), { f,b -> f.writeBytes(b) })
            val initial = history.save(file.name, "c".repeat(32), null, null, "sample-1", ".md",
                "v1","{}", file.readText(), ".md")
            assertEquals("sample-1", read())
            val next = history.save(file.name, "a".repeat(32), initial.id, initial.id, "sample-2", ".md",
                "v2","{}", file.readText(), ".md")
            assertEquals("sample-2", read())
            history.activate(file.name,"b".repeat(32),next.id,initial.id)
            assertEquals("sample-1", read())
            for (bad in listOf("../example.md",".hidden.md","/example.md","x/../../example.md"))
                assertTrue(runCatching { PhoneNote(base,"CircleNote",bad).current() }.isFailure)
            assertTrue(runCatching { PhoneNote(base,"../CircleNote",file.name).current() }.isFailure)
            assertTrue(runCatching { n.current().run(req("write_note")) }.isFailure)
            assertTrue(runCatching { n.current().run(req("read_note", JSONObject().put("path","b.md"))) }.isFailure)
            NotebookFiles(root).delete(file.name, file.readText())
            assertTrue(runCatching { read() }.isFailure)
        } finally { base.deleteRecursively() }
    }

    @Test fun boundedTextTasksAndPaging() {
        val n = PhoneText("sample", "待办：测试\n- [x] done\nTODO next", ".md", 10L)
        assertEquals(2, n.run(req("note_stats")).getInt("open"))
        assertEquals(1, n.run(req("note_stats")).getInt("done"))
        assertEquals(3, n.run(req("list_tasks")).getJSONArray("items").length())
        assertEquals(1, n.run(req("search_note",JSONObject().put("query","测试"))).getInt("matches"))
        val html = PhoneText("h","<body><script>secret()</script><p>hello</p><img src='private'/></body>",".html",1)
        assertEquals("hello", html.run(req("read_note")).getString("text").trim())
        val big = PhoneText("s","x".repeat(15999) + "🏡end",".txt",2)
        val first = big.run(req("read_note"))
        val args = JSONObject().put("offset",first.getInt("nextOffset")).put("version",first.getString("version"))
        assertEquals("🏡end",big.run(req("read_note",args)).getString("text"))
        assertEquals("version_changed",big.run(req("read_note",args.put("version","bad"))).getString("error"))
    }
}
