package com.circlenote.standalone

import android.content.Intent
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Draw with native touch input against the final APK, including its sandboxed HTML. */
@RunWith(AndroidJUnit4::class)
class AnnotationPinInstrumentedTest {
    @Test fun collapsedPinRemainsAtCircledPartOfLongParagraph() {
        val ins=InstrumentationRegistry.getInstrumentation()
        val fixture=File(ins.targetContext.filesDir,"notebooks/CircleNote").apply{mkdirs()}
        val text="前面的文字不应成为批注定位目标。".repeat(50)+"这里是实际圈选的位置。"
        val files=listOf(
            File(fixture,"annotation-pin-qa.html").apply{writeText("<html><style>body{margin:24px;font:18px/32px sans-serif}</style><body><p id='pin-qa-target'>"+text+"</p><div style='height:1000px'></div></body></html>")},
            File(fixture,"annotation-pin-qa.md").apply{writeText(text+"\n\n"+"后续正文。\n\n".repeat(50))}
        )
        val activity=ins.startActivitySync(Intent(ins.targetContext,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) as MainActivity
        lateinit var web:android.webkit.WebView
        ins.runOnMainSync { web=activity.bridge.webView }
        fun js(script:String):String {
            val latch=CountDownLatch(1);var value="null"
            ins.runOnMainSync { web.evaluateJavascript(script){value=it;latch.countDown()} }
            check(latch.await(5,TimeUnit.SECONDS));return value
        }
        fun waitFor(script:String){repeat(150){if(js(script)=="true")return;SystemClock.sleep(100)};error("Reader not ready: $script; UI="+js("document.body.innerText.slice(-1200)"))}
        fun input(x:Float,y:Float,action:Int,down:Long){
            val props=arrayOf(MotionEvent.PointerProperties().apply{id=0;toolType=MotionEvent.TOOL_TYPE_FINGER})
            val coords=arrayOf(MotionEvent.PointerCoords().apply{this.x=x;this.y=y;pressure=1f;size=.1f})
            val event=MotionEvent.obtain(down,SystemClock.uptimeMillis(),action,1,props,coords,0,0,1f,1f,0,0,InputDevice.SOURCE_TOUCHSCREEN,0)
            ins.runOnMainSync { web.dispatchTouchEvent(event) };event.recycle();SystemClock.sleep(25)
        }
        val results=JSONArray()
        try {
            for((index,file) in files.withIndex()){
                if(index>0){js("location.href='/'");SystemClock.sleep(300)}
                waitFor("(()=>{for(const k of Object.keys(localStorage))if(k.includes('annotation-pin-qa.'))localStorage.removeItem(k);const a=[...document.querySelectorAll('a[href^=\"/note/\"]')].find(a=>a.textContent.includes('"+file.name+"'));if(a){a.click();return true}return false})()")
                waitFor(if(index==0)"!!document.querySelector('.real-note-scroll iframe')?.contentDocument?.getElementById('pin-qa-target')" else "!!document.querySelector('.real-note-scroll article p')")
                js("(()=>{const h=document.querySelector('.real-note-scroll'),f=h.querySelector('iframe'),d=f?.contentDocument??document,p=f?d.getElementById('pin-qa-target'):h.querySelector('article p'),n=p.firstChild,r=d.createRange();r.setStart(n,n.length-8);r.setEnd(n,n.length);const b=[...r.getClientRects()].at(-1);if(f)f.contentWindow.scrollTo(0,b.top+f.contentWindow.scrollY-300);else h.scrollTo(0,b.top-h.getBoundingClientRect().top+h.scrollTop-300);return true})()")
                SystemClock.sleep(400)
                val box=JSONObject(js("(()=>{const h=document.querySelector('.real-note-scroll'),f=h.querySelector('iframe'),d=f?.contentDocument??document,p=f?d.getElementById('pin-qa-target'):h.querySelector('article p'),n=p.firstChild,r=d.createRange();r.setStart(n,n.length-8);r.setEnd(n,n.length);const b=[...r.getClientRects()].at(-1),o=f?.getBoundingClientRect()??{left:0,top:0};return {left:b.left+o.left,top:b.top+o.top,width:b.width,height:b.height,rootLeft:(f?d.body:h).getBoundingClientRect().left+o.left,ratio:innerWidth}})()"))
                val factor=web.width/box.getDouble("ratio")
                val left=maxOf(box.getDouble("left")-3,box.getDouble("rootLeft")+1).toFloat();val right=(box.getDouble("left")+box.getDouble("width")+3).toFloat()
                val top=(box.getDouble("top")-3).toFloat();val bottom=(box.getDouble("top")+box.getDouble("height")+3).toFloat()
                val outline=listOf(left to top,((left+right)/2) to top,right to top,right to bottom,((left+right)/2) to bottom,left to bottom,left to top)
                val down=SystemClock.uptimeMillis();input((left*factor).toFloat(),(top*factor).toFloat(),MotionEvent.ACTION_DOWN,down);SystemClock.sleep(550)
                val activated=js("(()=>{const h=document.querySelector('.real-note-scroll'),f=h.querySelector('iframe');return !!(f?.contentDocument?.body??h.querySelector('article')).hasAttribute('data-circle-drawing')})()")
                assertEquals("Long press activates circle; box="+box.toString(),"true",activated)
                for(point in outline.drop(1))input((point.first*factor).toFloat(),(point.second*factor).toFloat(),MotionEvent.ACTION_MOVE,down)
                input((left*factor).toFloat(),(top*factor).toFloat(),MotionEvent.ACTION_UP,down)
                waitFor("!!document.querySelector('[aria-label=\"缩小批注\"]')")
                val quote=js("document.querySelector('.annotation-move-handle span').textContent")
                assertTrue("Circle should quote only selected glyphs: "+quote,quote.length<80)
                js("document.querySelector('[aria-label=\"缩小批注\"]').click()")
                waitFor("!!document.querySelector('.annotation-pin')");SystemClock.sleep(150)
                val pin=JSONObject(js("(()=>{const b=document.querySelector('.annotation-pin').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2}})()"))
                val expectedX=box.getDouble("left")+box.getDouble("width")/2;val expectedY=box.getDouble("top")+box.getDouble("height")/2
                assertEquals("Pin should remain in circled line",expectedY,pin.getDouble("y"),20.0)
                assertEquals("Pin should remain beside circled glyphs",expectedX,pin.getDouble("x"),20.0)
                results.put(JSONObject().put("format",if(index==0)"html" else "markdown").put("quote",quote).put("deltaX",pin.getDouble("x")-expectedX).put("deltaY",pin.getDouble("y")-expectedY))
            }
            File(ins.targetContext.filesDir,"annotation-pin-qa.json").writeText(results.toString(2))
        } finally {ins.runOnMainSync{activity.finish()};files.forEach{it.delete()}}
    }
}
