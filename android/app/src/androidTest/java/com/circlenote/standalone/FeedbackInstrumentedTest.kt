package com.circlenote.standalone

import android.app.Activity
import android.app.Instrumentation
import android.content.ContentValues
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.SystemClock
import android.provider.MediaStore
import android.view.MotionEvent
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Public fixtures only; the actual Android system photo picker is used. */
@RunWith(AndroidJUnit4::class)
class FeedbackInstrumentedTest {
    @Test fun safeAreaAndEmbeddedImagesSurviveNativeSaveAndReopen() {
        val ins=InstrumentationRegistry.getInstrumentation()
        val context=ins.targetContext
        val root=File(context.filesDir,"notebooks/CircleNote").apply{mkdirs()}
        File(root,".guide-015").writeText("qa");File(root,".guide-017").writeText("qa")
        val html=File(root,"feedback-native.html").apply{writeText("<!doctype html><html><body><h1>HTML image acceptance</h1><p>Original text stays.</p></body></html>")}
        val md=File(root,"feedback-native.md").apply{writeText("# Markdown image acceptance\n\nOriginal text stays.")}
        val values=ContentValues().apply{put(MediaStore.Images.Media.DISPLAY_NAME,"circlenote-public-qa.png");put(MediaStore.Images.Media.MIME_TYPE,"image/png")}
        val uri=context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values)!!
        val bitmap=Bitmap.createBitmap(240,140,Bitmap.Config.ARGB_8888)
        Canvas(bitmap).apply{drawColor(Color.rgb(245,233,212));drawRect(20f,25f,80f,85f,Paint().apply{color=Color.rgb(245,64,1)});drawText("CircleNote",90f,62f,Paint().apply{color=Color.BLACK;textSize=20f})}
        context.contentResolver.openOutputStream(uri)!!.use{bitmap.compress(Bitmap.CompressFormat.PNG,100,it)};bitmap.recycle()
        val activity=ins.startActivitySync(Intent(context,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        lateinit var web:WebView
        ins.runOnMainSync{web=activity.bridge.webView}
        fun js(script:String):String{val latch=CountDownLatch(1);var result="null";ins.runOnMainSync{web.evaluateJavascript(script){result=it;latch.countDown()}};check(latch.await(5,TimeUnit.SECONDS));return result}
        fun waitFor(script:String){repeat(150){if(js(script)=="true")return;SystemClock.sleep(100)};error("Timed out: $script; page="+js("JSON.stringify({url:location.href,text:document.body.innerText,error:window.qaError})"))}
        fun tap(selector:String){
            val point=JSONObject(js("(()=>{const e=document.querySelector('$selector'),r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:innerWidth}})()"))
            val ratio=web.width/point.getDouble("w");val x=(point.getDouble("x")*ratio).toFloat();val y=(point.getDouble("y")*ratio).toFloat();val down=SystemClock.uptimeMillis()
            ins.runOnMainSync{val a=MotionEvent.obtain(down,down,MotionEvent.ACTION_DOWN,x,y,0);web.dispatchTouchEvent(a);a.recycle()}
            SystemClock.sleep(60)
            ins.runOnMainSync{val a=MotionEvent.obtain(down,SystemClock.uptimeMillis(),MotionEvent.ACTION_UP,x,y,0);web.dispatchTouchEvent(a);a.recycle()}
        }
        try{
            waitFor("!!document.querySelector('a[href*=\"feedback-native.html\"]')")
            fun open(name:String){js("(()=>{[...document.querySelectorAll('a[href^=\"/note/\"]')].find(a=>a.textContent.includes('$name')).click();return true})()");waitFor("location.pathname.endsWith('$name')&&document.querySelector('.reader-header h1')?.getAttribute('title')==='feedback-native'&&(document.querySelector('.real-note-scroll iframe')?.contentDocument?.body.textContent.includes('Original text stays.')||document.querySelector('.markdown-note')?.textContent.includes('Original text stays.'))===true")}
            open("feedback-native.html");js("window.addEventListener('error',e=>{window.qaError=e.message})")
            val location=IntArray(2);var insetTop=0
            ins.runOnMainSync{web.getLocationOnScreen(location);insetTop=ViewCompat.getRootWindowInsets(web)!!.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()).top}
            val header=JSONObject(js("(()=>{const r=document.querySelector('.reader-header').getBoundingClientRect();return {top:r.top,width:innerWidth}})()"))
            assertTrue("Header stays below status bar",location[1]+header.getDouble("top")*web.width/header.getDouble("width")>=insetTop-1)
            for(ext in listOf("html","md")){
                if(ext=="md"){waitFor("!!document.querySelector('a[href*=\"feedback-native.md\"]')");open("feedback-native.md")}
                tap(".reader-mode-toggle");waitFor("!!document.querySelector('.note-source-editor')")
                js("(()=>{const e=document.querySelector('.note-source-editor');e.setSelectionRange(e.value.length,e.value.length);return true})()")
                tap(".editor-image-tools button")
                var picked=false
                repeat(100){
                    if(!picked){
                        val tree=ins.uiAutomation.rootInActiveWindow
                        fun find(node:android.view.accessibility.AccessibilityNodeInfo?):android.view.accessibility.AccessibilityNodeInfo?{
                            if(node==null)return null
                            if(node.isClickable&&node.contentDescription?.toString()?.startsWith("Photo taken on")==true)return node
                            for(i in 0 until node.childCount){val match=find(node.getChild(i));if(match!=null)return match}
                            return null
                        }
                        val image=find(tree)
                        if(image!=null)picked=image.performAction(android.view.accessibility.AccessibilityNodeInfo.ACTION_CLICK)
                        else SystemClock.sleep(100)
                    }
                }
                assertTrue("Actual system photo picker selected the public fixture",picked)
                waitFor("document.querySelector('.note-source-editor')?.value.includes('data:image/png;base64,')===true")
                waitFor("document.querySelector('.reader-save')?.disabled===false")
                js("document.querySelector('.reader-save').click()")
                waitFor("!document.querySelector('.note-source-editor')&&!!document.querySelector('.artifact-current-label')")
                val loaded=if(ext=="html")"document.querySelector('.real-note-scroll iframe')?.contentDocument?.querySelector('img')" else "document.querySelector('.markdown-note img')"
                waitFor("(()=>{const i=$loaded;return !!i&&i.complete&&i.naturalWidth===240})()")
                js("window.qaBeforeReopen=true;location.href='/'")
                waitFor("window.qaBeforeReopen===undefined&&!!document.querySelector('a[href*=\"feedback-native.$ext\"]')")
                open("feedback-native.$ext")
                waitFor("(()=>{const i=$loaded;return !!i&&i.complete&&i.naturalWidth===240})()")
                assertEquals("Original text preserved","true",js("document.querySelector('.real-note-scroll')?.innerText.includes('Original text stays.')||document.querySelector('.real-note-scroll iframe')?.contentDocument?.body.innerText.includes('Original text stays.')"))
            }
            ins.uiAutomation.takeScreenshot()?.let{shot->File(context.filesDir,"feedback-native.png").outputStream().use{shot.compress(Bitmap.CompressFormat.PNG,100,it)};shot.recycle()}
            val out=File(context.filesDir,"feedback-native-result.json");out.writeText("{\"passed\":true,\"nativePicker\":true,\"htmlAndMarkdownSaveReload\":true,\"statusBar\":true}")
        }finally{ins.runOnMainSync{activity.finish()};context.contentResolver.delete(uri,null,null);html.delete();md.delete()}
    }
}
