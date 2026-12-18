package com.circlenote.standalone

import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.chaquo.python.Python
import com.chaquo.python.android.AndroidPlatform
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.InetAddress
import java.net.ServerSocket
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** Real Android Python/Hermes; public fixture text, no real cloud credentials. */
@RunWith(AndroidJUnit4::class)
class HermesRuntimeInstrumentedTest {
    class Sink(private val noteRoot: File) {
        val chunks = StringBuilder()
        val toolCalls = AtomicInteger()
        fun onDelta(text: String) { chunks.append(text) }
        fun onTool() { toolCalls.incrementAndGet() }
        fun isCancelled(): Boolean = false
        fun createNote(path: String, content: String): String = NotebookFiles(noteRoot).create(path, content).put("projectId", "CircleNote").toString()
    }
    @Test fun onlyUserCredentialsAreUsedAndClearingRemovesThem() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals("com.circlenote.standalone",context.packageName)
        val store=HermesStore(context)
        for (provider in listOf("stepfun","kimicode","deepseek")) {
            store.clear(provider)
            val blank=store.save(JSONObject().put("provider",provider).put("apiKey",""))
            assertFalse(blank.getBoolean("keyConfigured"));assertEquals("none",blank.getString("keySource"));assertFalse(blank.has("apiKey"))
            for (name in HermesConfig.providers.keys) assertFalse(blank.getJSONObject("profiles").getJSONObject(name).has("apiKey"))
            val own=store.save(JSONObject().put("provider",provider).put("apiKey","fixture-user-key"))
            assertEquals("custom",own.getString("keySource"));assertEquals("fixture-user-key",store.get().getString("apiKey"))
            assertEquals("none",store.clear(provider).getString("keySource"))
        }
        store.save(JSONObject().put("provider","stepfun").put("model","step-3.5-flash").put("apiKey","fixture-model-switch-key"))
        store.save(JSONObject().put("provider","stepfun").put("model","step-5-preview").put("apiKey",""))
        assertEquals("step-5-preview",store.get().getString("model"));assertEquals("fixture-model-switch-key",store.get().getString("apiKey"))
        assertEquals("custom",store.public().getString("keySource"));store.clear("stepfun")
        val step=store.save(JSONObject().put("provider","stepfun"))
        assertEquals("step-5-preview",step.getString("model"))
        val voice=CloudStore(context);voice.clear("stepfun")
        assertEquals("", voice.get("stepfun").getString("apiKey"))
        assertFalse(voice.public().getJSONObject("profiles").getJSONObject("stepfun").getBoolean("keyConfigured"))
        voice.save(JSONObject().put("provider","stepfun").put("apiKey","fixture-user-asr-key"))
        assertTrue(voice.get("stepfun").getString("apiKey").isNotEmpty())
        voice.clear("stepfun");assertEquals("", voice.get("stepfun").getString("apiKey"))
    }
    @Test fun realAndroidHermesBootsCallsNoteToolAndStreams() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals("com.circlenote.standalone", context.packageName)
        Log.i("HermesAcceptance", "phase: Python start")
        if (!Python.isStarted()) Python.start(AndroidPlatform(context))
        val python = Python.getInstance()
        Log.i("HermesAcceptance", "phase: native imports")
        for (module in listOf("pydantic_core", "jiter", "psutil", "openai")) assertNotNull(python.getModule(module))
        val home = File(context.cacheDir, "hermes-instrumentation-profile")
        val module = python.getModule("circlenote_hermes")
        Log.i("HermesAcceptance", "phase: initialize")
        val meta = JSONObject(module.callAttr("initialize", home.absolutePath).toString())
        assertTrue(meta.getBoolean("ready")); assertEquals(8, meta.getJSONArray("tools").length())
        Log.i("HermesAcceptance", "phase: initialized")
        val requests = CopyOnWriteArrayList<JSONObject>()
        val server = ServerSocket(0, 2, InetAddress.getByName("127.0.0.1"))
        server.soTimeout = 150000
        val worker = thread(isDaemon = true, name = "HermesAcceptanceModel") {
            try {
                while (requests.size < 2) {
                    server.accept().use { socket ->
                        Log.i("HermesAcceptance", "fixture: accepted request")
                        socket.soTimeout = 15000
                        val input = socket.getInputStream().buffered(); val headers = ByteArrayOutputStream()
                        while (!headers.toString("US-ASCII").endsWith("\r\n\r\n")) {
                            val byte = input.read(); check(byte >= 0 && headers.size() < 65536); headers.write(byte)
                        }
                        val headerText = headers.toString("US-ASCII")
                        if (headerText.startsWith("GET ")) {
                            // Hermes asks compatible endpoints for model metadata before inference.
                            val json = "{\"data\":[{\"id\":\"test-model\",\"context_length\":131072}]}"
                            socket.getOutputStream().apply {
                                write("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${json.toByteArray().size}\r\nConnection: close\r\n\r\n$json".toByteArray()); flush()
                            }
                            return@use
                        }
                        val length = Regex("Content-Length: ([0-9]+)", RegexOption.IGNORE_CASE).find(headerText)!!.groupValues[1].toInt()
                        check(length <= 400000)
                        val bytes = ByteArray(length); var offset = 0
                        while (offset < length) { val n = input.read(bytes, offset, length-offset); check(n > 0); offset += n }
                        val body = JSONObject(String(bytes, Charsets.UTF_8)); requests.add(body); Log.i("HermesAcceptance", "fixture: received body ${requests.size}")
                        val second = body.getJSONArray("messages").toString().contains("\"role\":\"tool\"")
                        val calls = JSONArray().put(JSONObject().put("index", 0).put("id", "call_note").put("type", "function").put("function", JSONObject().put("name", "circlenote_apply_revision").put("arguments", "{\"changes\":[{\"old_text\":\"Android current-note acceptance.\",\"new_text\":\"Android revised note.\"}]}")))
                            .put(JSONObject().put("index", 1).put("id", "call_create").put("type", "function").put("function", JSONObject().put("name", "circlenote_create_note").put("arguments", "{\"path\":\"android-created.md\",\"content\":\"# Native file created\"}")))
                        val delta = if (second) JSONObject().put("content", "Android Hermes core verified") else JSONObject().put("tool_calls", calls)
                        fun chunk(value: JSONObject, finish: String?): String = JSONObject().put("id", "qa").put("object", "chat.completion.chunk").put("model", "test-model").put("choices", JSONArray().put(JSONObject().put("index", 0).put("delta", value).put("finish_reason", finish ?: JSONObject.NULL))).toString()
                        val events = "data: ${chunk(delta, null)}\n\ndata: ${chunk(JSONObject(), if (second) "stop" else "tool_calls")}\n\ndata: [DONE]\n\n"
                        val output = socket.getOutputStream()
                        output.write("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n".toByteArray())
                        output.write(events.toByteArray()); output.flush()
                    }
                }
            } catch (error: Exception) { Log.e("HermesAcceptance", "fixture failed", error) }
        }
        try {
            val config = JSONObject().put("base", "http://127.0.0.1:${server.localPort}/v1").put("model", "test-model").put("apiKey", "isolated-test-key")
            val body = JSONObject().put("provider", "hermes").put("content", "Android current-note acceptance.").put("note", JSONObject().put("title", "Public acceptance note")).put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", "Search Android in this note"))).put("contexts", JSONArray()).put("revisionSource",JSONObject().put("content","# Android current-note acceptance.").put("format",".md"))
            val createdRoot=File(context.cacheDir,"mobile-created-qa").apply{deleteRecursively();mkdirs()}
            val sink = Sink(createdRoot)
            Log.i("HermesAcceptance", "phase: run")
            val result = JSONObject(module.callAttr("run", config.toString(), body.toString(), sink).toString())
            assertEquals("completed", result.getString("state")); assertTrue(result.getString("text").contains("Android Hermes core verified"))
            assertEquals(2, requests.size); assertEquals(2, sink.toolCalls.get()); assertTrue(sink.chunks.isNotEmpty())
            assertTrue(requests.last().getJSONArray("messages").toString().contains("staged"))
            assertEquals("# Native file created",File(createdRoot,"android-created.md").readText())
            val skills=python.getModule("tools.skills_tool")
            assertTrue(skills.callAttr("skills_list").toString().contains("note-writing"))
            assertTrue(skills.callAttr("skill_view","note-writing").toString().contains("circlenote_create_note"))
            createdRoot.deleteRecursively()
            val revision=result.getJSONObject("revision");assertEquals("# Android revised note.",revision.getString("content"));assertEquals(".md",revision.getString("format"))
            val fixture=File(context.cacheDir,"revision-e2e").apply{deleteRecursively();mkdirs()}
            val original=File(fixture,"note.md").apply{writeText("# Android current-note acceptance.")}
            val history=NoteHistory(File(fixture,"history"),{file,bytes->file.parentFile!!.mkdirs();file.writeBytes(bytes)})
            val saved=history.save("note.md","a".repeat(32),null,null,revision.getString("content"),".md","AI","{}",original.readText(),".md",original.readText(),{original.writeText(it)},"{\"kind\":\"source-snapshot\",\"annotationSession\":\"public fixture\"}")
            assertEquals("# Android revised note.",original.readText());assertEquals("# Android current-note acceptance.",history.read("note.md",saved.parentId!!).content);assertTrue(history.read("note.md",saved.parentId!!).version.provenance.contains("public fixture"))
            fixture.deleteRecursively()
            val tools = requests.first().getJSONArray("tools")
            assertEquals(8, tools.length()); assertFalse(tools.toString().contains("terminal"))
        } finally { server.close(); worker.join(1000) }
    }
}
