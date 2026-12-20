package com.circlenote.standalone

import java.io.File
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.json.JSONObject
import okio.ByteString.Companion.toByteString

class DeviceExchangeTest {
    @get:Rule val tmp=TemporaryFolder()
    private val base by lazy { tmp.newFolder("notebooks") }
    private val book by lazy { File(base,"CircleNote").apply { mkdirs() } }
    private val name="CircleNote/笔记/进展.md"
    private var valid=true
    private fun grant(write:Boolean=true):DeviceExchange {
        File(book,"笔记").mkdirs()
        return DeviceExchange(base,"test",setOf("CircleNote/笔记",DeviceFolders.PROJECTS),write,"Windows",
            { f,b -> f.parentFile!!.mkdirs(); f.writeBytes(b) }) { valid }
    }
    private val g by lazy { grant() }
    private fun DeviceExchange.ask(tool:String,vararg args:Pair<String,Any>):JSONObject {
        val a=JSONObject()
        args.forEach { a.put(it.first,it.second) }
        val session=run(JSONObject().put("tool","info")).optString("session")
        return run(JSONObject().put("session",session).put("tool",tool).put("args",a))
    }
    private fun DeviceExchange.read(path:String=name)=ask("read","path" to path,"revision" to "","offset" to 0)
    private fun save(value:String,baseRev:String="new",path:String=name):JSONObject {
        val b=value.toByteArray().toByteString()
        val init=g.ask("begin","path" to path,"revision" to baseRev,"bytes" to b.size,"sha256" to b.sha256().hex())
        if(init.has("error")) return init
        val id=init.getString("id")
        g.ask("chunk","id" to id,"offset" to 0,"data" to b.base64())
        return g.ask("save","id" to id)
    }
    @Test fun updateAndRestore() {
        val first=save("# 首版").getString("revision")
        val second=save("# 已修改",first).getString("revision")
        assertNotEquals(first,second)
        assertEquals("version_changed",save("冲突",first).getString("error"))
        assertEquals("# 已修改",File(base,name).readText())
        val history=NoteHistory(File(book,".circlenote-history"),{ _,_->error("read only") })
        val path=name.substringAfter('/')
        val versions=history.list(path).versions
        assertEquals("# 首版",history.read(path,versions.first().id).content)
        assertEquals("pending",g.ask("delete","path" to name,"revision" to second).getString("status"))
        assertTrue(g.ask("approve").has("error"))
        val request=g.removal!!
        assertTrue(File(base,name).exists())
        assertEquals("deleted",g.decide(request,true))
        assertEquals("expired",g.decide(request,true))
        assertFalse(File(base,name).exists())
        NotebookFiles(book).restore(File(book,".circlenote-trash").list()!!.single())
        assertEquals(second,g.read().getString("revision"))
    }
    @Test fun scopeAndReadOnly() {
        save("测试")
        val limited=grant(false)
        assertTrue(limited.read().has("data"))
        for(tool in listOf("delete","begin","chunk","save","approve"))
            assertEquals("readonly",limited.ask(tool).getString("error"))
        for(path in listOf("CircleNote/笔记/../进展.md","CircleNote/笔记/子项/进展.md","CircleNote/笔记/.hidden.txt",
              "CircleNote/笔记/a.exe","CircleNote/私密/进展.md","import_12345678/笔记/进展.md"))
            assertTrue(save("越权","new",path).has("error"))
        assertTrue(g.run(JSONObject().put("tool","list").put("session","old")).has("error"))
        assertEquals("saved",save("<h1>新项目</h1>","new",DeviceFolders.PROJECTS+"/新项目.html").getString("status"))
        valid=false
        assertTrue(g.read().has("error"))
    }
    @Test fun deletionBoundToReviewedVersion() {
        val first=save("a").getString("revision")
        g.ask("delete","path" to name,"revision" to first)
        assertEquals("rejected",g.decide(g.removal!!,false))
        g.ask("delete","path" to name,"revision" to first)
        save("b",first)
        assertEquals("version_changed",g.decide(g.removal!!,true))
        assertEquals("b",File(base,name).readText())
        assertTrue(save("   ",g.read().getString("revision")).has("error"))
    }
}
