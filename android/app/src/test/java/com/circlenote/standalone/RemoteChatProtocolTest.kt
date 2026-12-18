package com.circlenote.standalone
import org.junit.Assert.*
import org.junit.Test
import java.io.StringReader
import org.json.JSONObject
class RemoteChatProtocolTest {
    private val id = "a".repeat(32)
    private fun frame(text: String = "部分", state: String = "running") = JSONObject().put("id", id).put("state", state).put("text", text).toString()
    @Test fun endpointAllowsTls() {
        assertEquals("https://mac.example:3100/api/circlenote/chat/$id/events",RemoteChatProtocol.endpoint("https://mac.example:3100/",id))
        assertTrue(RemoteChatProtocol.endpoint("https://notes.example.test:3100",id).endsWith("/events"))
    }
    @Test fun rejectsArbitraryCleartextAndEmbeddedCredentialsOrPaths() {
        for (base in listOf("http://192.168.1.2:3100","https://u:p@mac.example","https://mac.example/x","https://mac.example?a=b","https://mac.example#x","https://localhost:3100","file:///tmp/x","https://mac.example:70000")) {
            try { RemoteChatProtocol.endpoint(base,id);fail(base) } catch (_:IllegalArgumentException) {}
        }
    }
    @Test fun jobIdCannotEscapeEndpoint() { try { RemoteChatProtocol.endpoint("https://mac.example","../other");fail() } catch (_:IllegalArgumentException) {} }
    @Test fun partialAndFinalFramesRemainOrderedWithCrlfAndHeartbeats() {
        val seen=mutableListOf<String>()
        RemoteChatProtocol.consume(StringReader(": heartbeat\r\n\r\ndata: ${frame("一")}\r\n\r\ndata: ${frame("一二","completed")}\n\n"),id){seen.add(it.getString("text"))}
        assertEquals(listOf("一","一二"),seen)
    }
    @Test fun multilineDataIsDecoded() {
        val data=frame("内容","completed").replace(",",",\ndata: ")
        var text="";RemoteChatProtocol.consume(StringReader("data: $data\n\n"),id){text=it.getString("text")};assertEquals("内容",text)
    }
    @Test fun eofWithoutTerminalIsAnInterruption() { try { RemoteChatProtocol.consume(StringReader("data: ${frame()}\n\n"),id){};fail() } catch (_:IllegalArgumentException) {} }
    @Test fun invalidSnapshotsAndOversizeEventsAreRejected() {
        for (data in listOf(frame().replace(id,"b".repeat(32)),frame(state="other"),frame("x".repeat(60001)))) {
            try { RemoteChatProtocol.snapshot(data,id);fail() } catch (_:IllegalArgumentException) {}
        }
        try { RemoteChatProtocol.consume(StringReader("data: "+"x".repeat(400001)),id){};fail() } catch (_:IllegalArgumentException) {}
    }
    @Test fun terminalErrorIsEmittedAndEndsStream() { var state="";RemoteChatProtocol.consume(StringReader("data: ${frame("收到的内容","error")}\n\n"),id){state=it.getString("state")};assertEquals("error",state) }
}
