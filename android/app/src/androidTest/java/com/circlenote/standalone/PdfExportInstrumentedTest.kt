package com.circlenote.standalone

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.SystemClock
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Exercises actual reader -> image embedding -> native print -> system Save as PDF. */
@RunWith(AndroidJUnit4::class)
class PdfExportInstrumentedTest {
 @Test fun htmlAndMarkdownExportWithImagesQuotesAndSystemPdfSave() {
  val ins=InstrumentationRegistry.getInstrumentation()
  val info=ins.uiAutomation.serviceInfo;info.flags=info.flags or android.accessibilityservice.AccessibilityServiceInfo.FLAG_REPORT_VIEW_IDS;ins.uiAutomation.serviceInfo=info
  val book=File(ins.targetContext.filesDir,"notebooks/CircleNote").apply{mkdirs()}
  val picture=File(book,"pdf-qa-picture.png")
  val bitmap=Bitmap.createBitmap(480,180,Bitmap.Config.ARGB_8888)
  Canvas(bitmap).apply{drawColor(Color.rgb(230,242,255));drawCircle(90f,90f,55f,Paint().apply{color=Color.rgb(35,110,210)});drawRect(190f,45f,430f,135f,Paint().apply{color=Color.rgb(20,155,115)})}
  picture.outputStream().use{bitmap.compress(Bitmap.CompressFormat.PNG,100,it)};bitmap.recycle()
  val html=File(book,"pdf-export-qa.html").apply{writeText("""<html><body><h1>圈选批注 PDF 示例</h1><p>PDF selectable body with <b>bold quoted words</b> across elements.</p><img src="pdf-qa-picture.png" alt="两种图形示意图"><p><a href="https://private.invalid/?access=fixture-secret">普通链接文字</a></p><p>中文正文可以复制与搜索。</p><table><tr><th>项目</th><th>说明</th></tr><tr><td>圈选引用</td><td>正文高亮对应批注编号</td></tr></table>${(1..45).joinToString(""){"<p>分页正文 $it — Public reading paragraph $it.</p>"}}</body></html>""")}
  val md=File(book,"pdf-export-qa.md").apply{writeText("# Markdown 导出\n\nMarkdown selectable quote.\n\n![图片](pdf-qa-picture.png)\n\n| 项目 | 说明 |\n|---|---|\n| A | 中文内容 |")}
  val activity=ins.startActivitySync(Intent(ins.targetContext,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
  lateinit var web:android.webkit.WebView;ins.runOnMainSync{web=activity.bridge.webView}
  fun js(code:String):String{val latch=CountDownLatch(1);var value="null";ins.runOnMainSync{web.evaluateJavascript(code){value=it;latch.countDown()}};check(latch.await(5,TimeUnit.SECONDS));return value}
  fun waitFor(code:String){repeat(200){if(js(code)=="true")return;SystemClock.sleep(100)};error("PDF condition not reached: $code / "+js("document.body.innerText.slice(-1800)"))}
  fun open(name:String){js("window.__pdfNavigating=true;location.href='/'");waitFor("!window.__pdfNavigating&&!!document.querySelector('#root .demo-app')");waitFor("(()=>{const a=[...document.querySelectorAll('a[href^=\"/note/\"]')].find(a=>a.textContent.includes('$name'));if(!a)return false;a.click();return true})()")}
  fun annotate(quote:String){
   waitFor("Object.keys(localStorage).some(k=>k.startsWith('circlenote.interaction.v1:')&&k.includes('pdf-export-qa'))")
   js("(()=>{const id=decodeURIComponent(location.pathname.split('/').pop()),k=Object.keys(localStorage).find(k=>k.startsWith('circlenote.interaction.v1:')&&k.endsWith(':'+id));const v=JSON.parse(localStorage.getItem(k));v.annotations=[{id:'pdf-public-a',quote:"+JSONObject.quote(quote)+",text:'请把这段说明写得更简洁。\\nKeep image and readable text.',created:'2026-10-21T12:00:00Z',collapsed:true},{id:'pdf-public-b',quote:'missing old quote',text:'旧引用也要保留 <script>alert(1)</script>',created:'2026-10-21T12:00:00Z'}];localStorage.setItem(k,JSON.stringify(v));window.__pdfReloading=true;location.href='/';return true})()")
   waitFor("!window.__pdfReloading&&!!document.querySelector('#root .demo-app')");open(if(quote.startsWith("Markdown"))"pdf-export-qa.md" else "pdf-export-qa.html")
  }
  fun exportCapture(){
   js("window.__pdf=null;window.__pdfNative=Capacitor.nativePromise;Capacitor.nativePromise=function(p,m,o){if(p==='PdfExport'){window.__pdf=o;return Promise.resolve({opened:true})}return window.__pdfNative(p,m,o)};document.querySelector('[aria-label=\"更多操作\"]').dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,pointerType:'mouse'}))")
   waitFor("[...document.querySelectorAll('[role=menuitem]')].some(e=>e.textContent.includes('导出 PDF'))")
   js("[...document.querySelectorAll('[role=menuitem]')].find(e=>e.textContent.includes('导出 PDF')).click()")
   waitFor("!!window.__pdf")
   assertEquals("true",js("(()=>{const d=new DOMParser().parseFromString(__pdf.html,'text/html');return !d.querySelector('script,iframe,link,a[href]')&&d.querySelectorAll('img').length===1&&d.querySelector('img').src.startsWith('data:image/png;base64,')&&d.querySelectorAll('.cn-pdf-entry').length===2&&d.querySelectorAll('.cn-pdf-mark').length>0&&d.body.textContent.includes('旧引用也要保留 <script>alert(1)</script>')&&!__pdf.html.includes('fixture-secret')&&__pdf.html.includes('正文引用未定位')})()"))
   js("Capacitor.nativePromise=window.__pdfNative")
  }
  fun find(node:AccessibilityNodeInfo?,id:String):AccessibilityNodeInfo?{if(node==null)return null;if(node.viewIdResourceName==id)return node;for(i in 0 until node.childCount){val child=find(node.getChild(i),id);if(child!=null)return child};return null}
  fun findText(n:AccessibilityNodeInfo?,text:String):AccessibilityNodeInfo?{
   if(n==null)return null
   if(n.text?.toString()==text)return n
   for(i in 0 until n.childCount){val match=findText(n.getChild(i),text);if(match!=null)return match};return null
  }
  fun clickText(text:String){
   repeat(100){var n=findText(ins.uiAutomation.rootInActiveWindow,text);if(n!=null){while(n!=null&&!n.isClickable)n=n.parent;if(n!=null&&n.performAction(AccessibilityNodeInfo.ACTION_CLICK))return};SystemClock.sleep(100)}
   error("Missing system text: $text")
  }
  fun dump(n:AccessibilityNodeInfo?):String {
   if(n==null)return "null"
   return "["+n.viewIdResourceName+":"+n.text+":"+n.contentDescription+"]"+(0 until n.childCount).joinToString(""){dump(n.getChild(it))}
  }
  fun clickId(id:String){
   repeat(200){val node=find(ins.uiAutomation.rootInActiveWindow,id);if(node!=null&&node.isEnabled){assertTrue(node.performAction(AccessibilityNodeInfo.ACTION_CLICK));return};SystemClock.sleep(100)}
   File(ins.targetContext.filesDir,"pdf-system-debug.png").outputStream().use{ins.uiAutomation.takeScreenshot()?.compress(Bitmap.CompressFormat.PNG,100,it)}
   error("Missing system control: $id / "+dump(ins.uiAutomation.rootInActiveWindow))
  }

  try{
   waitFor("!!document.querySelector('#root .demo-app')")
   open("pdf-export-qa.md");waitFor("!!document.querySelector('.real-note-scroll article')");annotate("Markdown selectable quote.");waitFor("!!document.querySelector('.real-note-scroll article img')");exportCapture()
   open("pdf-export-qa.html");waitFor("!!document.querySelector('.real-note-scroll iframe')?.contentDocument?.body");annotate("bold quoted words across elements.");waitFor("!!document.querySelector('.real-note-scroll iframe')?.contentDocument?.querySelector('img')");exportCapture()
   val result=JSONObject(js("({name:__pdf.name,html:__pdf.html})"))
   File(ins.targetContext.filesDir,"pdf-qa-export.html").writeText(result.getString("html"))
   js("window.__pdfPrinted=false;Capacitor.nativePromise('PdfExport','print',window.__pdf).then(()=>window.__pdfPrinted=true)")
   waitFor("window.__pdfPrinted===true")
   clickId("com.android.printspooler:id/destination_spinner")
   clickText("Save as PDF")
   clickId("com.android.printspooler:id/print_button")
   // DocumentsUI is the system's destination picker, not an app-owned silent write.
   clickId("android:id/button1")
   SystemClock.sleep(1500)
   val fileCheck=ins.uiAutomation.executeShellCommand("head -c 5 /sdcard/Download/pdf-export-qa-批注.pdf")
   val signature=android.os.ParcelFileDescriptor.AutoCloseInputStream(fileCheck).use{String(it.readBytes())}
   assertEquals("%PDF-",signature)
   assertEquals("true",js("!document.querySelector('.voice-notice[role=alert]')"))
   println("PDF_SYSTEM_SAVE_COMPLETED name="+result.getString("name"))
  }finally{ins.runOnMainSync{activity.finish()};html.delete();md.delete();picture.delete()}
 }
}
