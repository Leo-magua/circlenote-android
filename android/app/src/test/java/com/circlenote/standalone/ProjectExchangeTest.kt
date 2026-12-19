package com.circlenote.standalone

import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.GZIPOutputStream
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ProjectExchangeTest {
    @get:Rule val tmp = TemporaryFolder()
    private var valid = true
    private val root by lazy { tmp.newFolder("CircleNote") }
    private val scope by lazy {
        ProjectExchange(root, "test", { f,b -> f.parentFile!!.mkdirs(); f.writeBytes(b) }, { valid })
    }
    private val name = "项目一.html"
    private val file get() = File(root,"项目总览/$name")
    private val html = "<html><body><h1>项目一</h1><p>验证</p></body></html>"
    private fun call(tool: String, vararg args: Pair<String,Any>): JSONObject {
        val data = JSONObject()
        args.forEach { data.put(it.first,it.second) }
        return scope.run(JSONObject().put("tool","project_"+tool).put("args",data))
    }
    private fun read() = call("read","name" to name,"offset" to 0,"revision" to "")
    private fun send(id: String, content: String, base: String = "new", bad: Boolean = false): JSONObject {
        val raw = content.toByteArray()
        val bytes = ByteArrayOutputStream().also { out -> GZIPOutputStream(out).use { it.write(raw) } }.toByteArray()
        val init = call("begin","id" to id,"name" to name,"base" to base,"bytes" to raw.size,
            "sha256" to if (bad) "0".repeat(64) else raw.toByteString().sha256().hex())
        if (init.has("error")) return init
        var pos = 0
        while (pos < bytes.size) {
            val part = bytes.copyOfRange(pos, minOf(pos+31,bytes.size))
            pos = call("chunk","id" to id,"data" to part.toByteString().base64(),"offset" to pos).getInt("offset")
        }
        return call("review","id" to id)
    }

    @Test fun confirmCreateThenUpdateAndRecoverHistory() {
        assertEquals("pending",send("1".repeat(32),html).getString("status"))
        assertFalse(file.exists())
        assertTrue(call("approve","id" to "1".repeat(32)).has("error"))
        val first = scope.pending!!
        assertEquals("saved",scope.decide(first,true))
        assertEquals("expired",scope.decide(first,true))
        assertEquals(html,file.readText())
        val revision = read().getString("revision")
        assertEquals("version_changed",send("2".repeat(32),html+"x").getString("error"))
        val next = html.replace("验证","已完成")
        assertEquals("pending",send("3".repeat(32),next,revision).getString("status"))
        assertEquals("saved",scope.decide(scope.pending!!,true))
        assertEquals(next,file.readText())
        assertNotEquals(revision,read().getString("revision"))
        val path = "项目总览/$name"
        val ledger = NoteHistory(File(root,".circlenote-history"), { _,_ -> error("no writes") })
        assertEquals(html,ledger.read(path,ledger.list(path).versions.first().id).content)
        assertEquals("saved",call("status","id" to "3".repeat(32)).getString("status"))
    }

    @Test fun cannotEscapeOrWriteOnConflictRejectionAndExpiry() {
        File(root,"private.html").writeText("private")
        for (n in listOf("../private.html","a/abc.html","a.txt",".hidden.html","/private.html")) {
            assertTrue(call("read","name" to n,"offset" to 0,"revision" to "").has("error"))
        }
        assertEquals(0,call("list","offset" to 0).getJSONArray("files").length())
        assertTrue(send("1".repeat(32),html,bad=true).has("error"))
        assertNull(scope.pending)
        send("2".repeat(32),html)
        assertEquals("rejected",scope.decide(scope.pending!!,false))
        assertFalse(file.exists())
        send("3".repeat(32),html)
        file.parentFile!!.mkdirs()
        file.writeText("phone change")
        assertEquals("version_changed",scope.decide(scope.pending!!,true))
        assertEquals("phone change",file.readText())
        send("4".repeat(32),html,read().getString("revision"))
        valid = false
        assertEquals("expired",scope.decide(scope.pending!!,true))
        assertTrue(read().has("error"))
        assertEquals("phone change",file.readText())
    }
}
