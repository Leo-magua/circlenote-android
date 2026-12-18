package com.circlenote.standalone

import android.content.Intent
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Native two-finger input against the final APK's actual reader and sandboxed HTML. */
@RunWith(AndroidJUnit4::class)
class NoteCanvasInstrumentedTest {
    @Test fun nativePinchPanAndSingleFingerScrollInHtmlAndMarkdown() {
        val ins=InstrumentationRegistry.getInstrumentation()
        val fixture=File(ins.targetContext.filesDir,"notebooks/CircleNote").apply{mkdirs()}
        val htmlFile=File(fixture,"canvas-native-qa.html").apply{writeText("<html><body><h1>Public HTML gesture acceptance</h1>"+(1..90).joinToString(""){"<p>Public paragraph $it for native pinch, pan and scroll.</p>"}+"</body></html>")}
        val mdFile=File(fixture,"canvas-native-qa.md").apply{writeText("# Public Markdown gesture acceptance\n\n"+(1..90).joinToString("\n\n"){"Public paragraph $it for native pinch, pan and scroll."})}
        val activity=ins.startActivitySync(Intent(ins.targetContext,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        lateinit var web:android.webkit.WebView
        ins.runOnMainSync { web=activity.bridge.webView }
        fun js(script:String):String {
            val latch=CountDownLatch(1);var value="null"
            ins.runOnMainSync { web.evaluateJavascript(script){value=it;latch.countDown()} }
            check(latch.await(5,TimeUnit.SECONDS));return value
        }
        fun waitFor(script:String) { repeat(120){if(js(script)=="true")return;SystemClock.sleep(100)};error("Reader did not become ready: $script") }
        try {
            waitFor("!!document.querySelector('a[href^=\"/note/\"]')")
            // Only public fixture files in this isolated emulator; never the phone's data.
            waitFor("(()=>{const a=[...document.querySelectorAll('a[href^=\"/note/\"]')].find(a=>a.textContent.includes('canvas-native-qa.html'));if(a){a.click();return true}return false})()")
            waitFor("!!document.querySelector('.real-note-scroll iframe')?.contentDocument?.body?.innerText")
            fun snapshot():JSONObject=JSONObject(js("(()=>{const h=document.querySelector('.real-note-scroll'),v=h.parentElement,r=v.getBoundingClientRect(),f=h.querySelector('iframe'),m=new DOMMatrix(getComputedStyle(h).transform);return {scale:m.a,x:m.e,y:m.f,left:r.left,top:r.top,width:r.width,height:r.height,ratio:innerWidth,scroll:f?.contentWindow.scrollY??h.scrollTop,outerScroll:v.scrollTop,annotations:document.querySelectorAll('.real-annotation-anchor,.annotation-pin').length}})()"))
            fun input(points:List<Pair<Float,Float>>,action:Int,down:Long) {
                val props=Array(points.size){i->MotionEvent.PointerProperties().apply{id=i;toolType=MotionEvent.TOOL_TYPE_FINGER}}
                val coords=Array(points.size){i->MotionEvent.PointerCoords().apply{x=points[i].first;y=points[i].second;pressure=1f;size=.1f}}
                val event=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,points.size,props,coords,0,0,1f,1f,0,0,InputDevice.SOURCE_TOUCHSCREEN,0)
                ins.runOnMainSync { web.dispatchTouchEvent(event) };event.recycle();SystemClock.sleep(20)
            }
            fun twoFinger(zoom:Boolean) {
                val s=snapshot();val px=web.width/s.getDouble("ratio");val x=(s.getDouble("left")+s.getDouble("width")/2)*px;val y=(s.getDouble("top")+s.getDouble("height")*.45)*px;val d=40*px;val down=SystemClock.uptimeMillis()
                fun pair(t:Double):List<Pair<Float,Float>> {val radius=if(zoom)d*(1+.5*t) else d;val dx=if(zoom)0.0 else 25*px*t;val dy=if(zoom)0.0 else 35*px*t;return listOf((x-radius+dx).toFloat() to (y+dy).toFloat(),(x+radius+dx).toFloat() to (y+dy).toFloat())}
                input(pair(0.0).take(1),MotionEvent.ACTION_DOWN,down);input(pair(0.0),MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT),down)
                for(i in 1..16)input(pair(i/16.0),MotionEvent.ACTION_MOVE,down)
                input(pair(1.0),MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT),down);input(pair(1.0).take(1),MotionEvent.ACTION_UP,down);SystemClock.sleep(150)
            }
            fun scrollOneFinger() {
                val s=snapshot();val px=web.width/s.getDouble("ratio");val x=((s.getDouble("left")+s.getDouble("width")*.55)*px).toFloat();val y=((s.getDouble("top")+s.getDouble("height")*.65)*px).toFloat();val down=SystemClock.uptimeMillis()
                input(listOf(x to y),MotionEvent.ACTION_DOWN,down)
                for(i in 1..12)input(listOf(x to (y-i*12*px).toFloat()),MotionEvent.ACTION_MOVE,down)
                input(listOf(x to (y-144*px).toFloat()),MotionEvent.ACTION_UP,down);SystemClock.sleep(300)
                assertTrue("Single finger should scroll document",snapshot().getDouble("scroll")>s.getDouble("scroll"));assertEquals(0,snapshot().getInt("annotations"))
            }
            fun verifyCanvas() {
                val initial=snapshot();assertEquals(1.0,initial.getDouble("scale"),.01)
                twoFinger(true);val zoomed=snapshot();assertEquals("Native pinch must scale note only",1.5,zoomed.getDouble("scale"),.12)
                twoFinger(false);val moved=snapshot();assertEquals(zoomed.getDouble("scale"),moved.getDouble("scale"),.02);assertTrue(moved.getDouble("x")>zoomed.getDouble("x")+15);assertTrue(moved.getDouble("y")>zoomed.getDouble("y")+25);assertEquals(0,moved.getInt("annotations"));assertEquals(0,moved.getInt("outerScroll"))
                scrollOneFinger()
                assertEquals("true",js("(()=>{document.querySelector('.note-canvas-reset').click();return true})()"));SystemClock.sleep(100);assertEquals(1.0,snapshot().getDouble("scale"),.01)
            }
            verifyCanvas()
            js("window.qaNavigating=true;location.href='/'")
            waitFor("window.qaNavigating===undefined&&!!document.querySelector('a[href^=\"/note/\"]')")
            waitFor("(()=>{const a=[...document.querySelectorAll('a[href^=\"/note/\"]')].find(a=>a.textContent.includes('canvas-native-qa.md'));if(a){a.click();return true}return false})()")
            waitFor("!!document.querySelector('.real-note-scroll article')")
            verifyCanvas()
        } finally { ins.runOnMainSync { activity.finish() };htmlFile.delete();mdFile.delete() }
    }
}
