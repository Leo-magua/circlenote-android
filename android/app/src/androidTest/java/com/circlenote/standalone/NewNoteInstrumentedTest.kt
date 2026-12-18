package com.circlenote.standalone

import android.content.Intent
import android.os.SystemClock
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** UI through the real WebView and LocalNotebook bridge; only isolated emulator notes. */
@RunWith(AndroidJUnit4::class)
class NewNoteInstrumentedTest {
    @Test fun blankPageInputDateAndNativeSaveSurviveRelaunch() {
        val ins = InstrumentationRegistry.getInstrumentation()
        val context = ins.targetContext
        val root = File(context.filesDir, "notebooks/CircleNote").apply { mkdirs() }
        val fixture = File(root, "qa-date.html").apply { writeText("<p>Date fixture</p>") }
        val name = "qa-new-page-${System.currentTimeMillis()}"
        val activity = ins.startActivitySync(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        lateinit var web: WebView
        ins.runOnMainSync { web = activity.bridge.webView }
        fun js(script: String): String {
            val latch = CountDownLatch(1); var result = "null"
            ins.runOnMainSync { web.evaluateJavascript(script) { result = it; latch.countDown() } }
            check(latch.await(5, TimeUnit.SECONDS)); return result
        }
        fun waitFor(script: String) {
            repeat(150) { if (js(script) == "true") return; SystemClock.sleep(100) }
            error("Timed out: $script; page=" + js("JSON.stringify({url:location.href,text:document.body.innerText})"))
        }
        try {
            waitFor("!!document.querySelector('.source-create')")
            js("[...document.querySelectorAll('.source-toggle')].filter(e=>e.getAttribute('aria-expanded')==='false').forEach(e=>e.click());true")
            waitFor("!![...document.querySelectorAll('.tree-file')].find(e=>e.textContent.includes('qa-date.html'))")
            assertEquals("Native Unix seconds display today's date", "true", js("[...document.querySelectorAll('.tree-file')].find(e=>e.textContent.includes('qa-date.html')).textContent.includes(new Date().toLocaleDateString('zh-CN',{month:'short',day:'numeric'}))"))
            js("document.querySelector('.source-create').click();true")
            waitFor("!!document.querySelector('input[aria-label=\"新笔记文件名\"]')")
            js("(()=>{const e=document.querySelector('input[aria-label=\"新笔记文件名\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,'$name');e.dispatchEvent(new Event('input',{bubbles:true}));return true})()")
            js("document.querySelector('.local-note-create-form').requestSubmit();true")
            waitFor("!!document.querySelector('.page-note-editor')")
            assertEquals("New page has no template or source", "true", js("document.querySelector('.page-note-editor').textContent===''&&!document.querySelector('.note-source-editor')"))
            assertEquals("Page takes input focus", "true", js("document.activeElement===document.querySelector('.page-note-editor')"))
            assertTrue("Real native HTML file created", File(root, "$name.html").readText().contains("data-circlenote-page=\"1\""))
            js("document.querySelector('.page-note-editor').focus();document.execCommand('insertText',false,'空白页正文 <tag> & 内容');true")
            ins.sendStringSync(" native keyboard")
            waitFor("document.querySelector('.page-note-editor').textContent.includes('native keyboard')")
            js("document.querySelector('.reader-save').click();true")
            waitFor("!!document.querySelector('.artifact-current-label')&&!document.querySelector('.page-note-editor')")
            waitFor("document.querySelector('.real-note-scroll iframe')?.contentDocument?.body.textContent.includes('空白页正文 <tag> & 内容 native keyboard')===true")
            js("window.qaReload=true;location.href='/';true")
            waitFor("window.qaReload===undefined&&!![...document.querySelectorAll('.tree-file')].find(e=>e.textContent.includes('$name.html'))")
            js("[...document.querySelectorAll('.tree-file')].find(e=>e.textContent.includes('$name.html')).click();true")
            waitFor("document.querySelector('.real-note-scroll iframe')?.contentDocument?.body.textContent.includes('空白页正文 <tag> & 内容 native keyboard')===true")
            js("document.querySelector('.reader-mode-toggle').click();true")
            waitFor("!!document.querySelector('.page-note-editor')")
            assertEquals("Saved page remains visually editable", "true", js("document.querySelector('.page-note-editor').textContent.includes('native keyboard')&&!document.querySelector('.note-source-editor')"))
            File(context.filesDir, "new-note-native-result.json").writeText("{\"passed\":true,\"nativeUnixSecondDates\":true,\"blankFocusedPage\":true,\"nativeKeyboardInput\":true,\"nativeCreateVersionSaveReload\":true}")
        } finally { ins.runOnMainSync { activity.finish() }; fixture.delete() }
    }
}
