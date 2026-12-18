package com.circlenote.standalone
import android.content.Intent
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
/** Real native HTTPS from final APK. Credentials arrive in a private runtime fixture. */
@RunWith(AndroidJUnit4::class)
class CloudDirectoryInstrumentedTest {
 @Test fun tokenConnectsCloudAndRendersReadonlyHtmlWithoutTailscale() {
  val ins=InstrumentationRegistry.getInstrumentation();val fixture=File(ins.targetContext.filesDir,"cloud-qa019.json");assertTrue("Runtime credential fixture required",fixture.isFile)
  val cfg=JSONObject(fixture.readText());val token=cfg.getString("token");val base=cfg.getString("endpoint")
  val activity=ins.startActivitySync(Intent(ins.targetContext,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
  lateinit var web:android.webkit.WebView;ins.runOnMainSync{web=activity.bridge.webView}
  fun js(code:String):String{val latch=CountDownLatch(1);var value="null";ins.runOnMainSync{web.evaluateJavascript(code){value=it;latch.countDown()}};check(latch.await(5,TimeUnit.SECONDS));return value}
  fun waitFor(code:String){repeat(200){if(js(code)=="true")return;SystemClock.sleep(100)};error("Cloud UI condition not reached")}
  try{
   waitFor("!!document.querySelector('#root .demo-app')");js("location.href='/settings/connectors/new'")
   waitFor("!!document.querySelector('select[aria-label=\"笔记位置\"]')")
   js("(()=>{const e=document.querySelector('select[aria-label=\"笔记位置\"]');e.value='cloud';e.dispatchEvent(new Event('change',{bubbles:true}));return true})()")
   waitFor("!!document.querySelector('input[aria-label=\"访问 Token\"]')")
   assertEquals("true",js("document.querySelector('input[type=url]').value==="+JSONObject.quote(base)))
   js("(()=>{const e=document.querySelector('input[aria-label=\"访问 Token\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,"+JSONObject.quote(token)+");e.dispatchEvent(new Event('input',{bubbles:true}));return true})()")
   waitFor("document.querySelector('select[aria-label=\"已授权目录\"]')?.value==='/shared'")
   js("[...document.querySelectorAll('button')].find(b=>b.textContent==='测试连接').click()")
   waitFor("[...document.querySelectorAll('[role=status]')].some(e=>e.textContent.includes('连接成功'))")
   js("document.querySelector('button[type=submit]').click()");waitFor("location.pathname==='/settings/connectors'");js("location.href='/'")
   waitFor("[...document.querySelectorAll('.tree-folder')].some(b=>b.textContent.includes('全局圈选PRD'))")
   js("(()=>{const b=[...document.querySelectorAll('.tree-folder')].find(b=>b.textContent.includes('全局圈选PRD'));if(b.getAttribute('aria-expanded')==='false')b.click();return true})()")
   waitFor("[...document.querySelectorAll('a[href^=\"/note/\"]')].some(a=>a.textContent.includes('01-全局圈选PRD-v0.3.html'))")
   js("[...document.querySelectorAll('a[href^=\"/note/\"]')].find(a=>a.textContent.includes('01-全局圈选PRD-v0.3.html')).click()")
   waitFor("!!document.querySelector('.real-note-scroll iframe')?.contentDocument?.body?.innerText")
   assertEquals("true",js("!document.querySelector('[aria-label=\"切换到编辑模式\"]')"))
   assertEquals("false",js("document.body.innerText.includes("+JSONObject.quote(token)+")"));assertEquals("false",js("location.href.includes("+JSONObject.quote(token)+")"));assertEquals("false",js("!!document.querySelector('.annotation-sync-error')"))
  }finally{
   js("(()=>{const k='circlenote.connectors.v2',v=JSON.parse(localStorage.getItem(k)||'[]');localStorage.setItem(k,JSON.stringify(v.filter(c=>c.type!=='云端目录')));return true})()")
   fixture.delete();ins.runOnMainSync{activity.finish()}
  }
 }
}
