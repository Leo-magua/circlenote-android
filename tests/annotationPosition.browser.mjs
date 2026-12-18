import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
const require=createRequire(import.meta.url),{buildSync}=require('esbuild')
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const component=process.env.BASELINE_ROOT?resolve(process.env.BASELINE_ROOT,'src/components/RealAnnotations.tsx'):'./src/components/RealAnnotations'
const entry=`
import React,{useRef,useState} from 'react';import{createRoot}from'react-dom/client';
import RealAnnotations from '${component}';
import{bindNoteCircle}from'./src/lib/noteCircle';
import{circledText}from'./src/lib/circledText';import{findQuoteRange,rectsCenter}from'./src/lib/annotationPin';
window.qa={circledText,findQuoteRange,rectsCenter,bindNoteCircle};
window.mount=(html,frame)=>{
 function App(){const host=useRef(null),camera=useRef({scale:1,x:0,y:0}),[annotations,setAnnotations]=useState([]);
 window.setAnnotations=setAnnotations;window.camera=camera;
 return <div className="real-reader" style={{width:'min(390px,100vw)',height:650}}><div className="real-note-viewport"><div ref={host} className="real-note-scroll">{frame?<iframe style={{width:'100%',height:'100%',border:0}} sandbox="allow-same-origin" srcDoc={html}/>:<article dangerouslySetInnerHTML={{__html:html}}/>}</div></div><RealAnnotations host={host} camera={camera} annotations={annotations} selected={null} cursor={null} onChange={()=>{}} onFocus={()=>{}} onTap={()=>{}} onRemove={()=>{}} onCollapse={()=>{}} onResize={()=>{}}/></div>}
 createRoot(document.getElementById('root')).render(<App/>);
};`
const script=buildSync({stdin:{contents:entry,loader:'tsx',resolveDir:resolve('.')},bundle:true,format:'iife',jsx:'automatic',write:false}).outputFiles[0].text
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})})
const styles=readFileSync('src/index.css','utf8')+readFileSync('src/structure.css','utf8')+readFileSync('src/spatial.css','utf8')
const reports=[];mkdirSync('artifacts',{recursive:true})
try{
 const page=await browser.newPage({viewport:{width:430,height:780}})
 await page.setContent('<style>body{margin:0}p{font:18px/28px monospace;width:330px;margin:0}</style><p id="long"></p>')
 await page.addScriptTag({content:script})
 const long=await page.evaluate(()=>{
  const p=document.getElementById('long');p.textContent='前面的文字不应成为批注定位目标。'.repeat(14)+'这里是实际圈选的位置😀';
  const node=p.firstChild,range=document.createRange();range.setStart(node,p.textContent.length-'这里是实际圈选的位置😀'.length);range.setEnd(node,node.length);
  const box=range.getBoundingClientRect(),polygon=[{x:box.left-1,y:box.top-1},{x:box.right+1,y:box.top-1},{x:box.right+1,y:box.bottom+1},{x:box.left-1,y:box.bottom+1}];
  let selection;const dispose=qa.bindNoteCircle(p,true,value=>{selection=value},window,()=>{});
  const first=polygon[0];p.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:1,pointerType:'mouse',button:0,clientX:first.x,clientY:first.y}));
  const outline=[first,{x:(polygon[0].x+polygon[1].x)/2,y:first.y},...polygon.slice(1),first];
  for(const point of outline.slice(1))document.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,clientX:point.x,clientY:point.y}));
  document.dispatchEvent(new PointerEvent('pointerup',{pointerId:1}));dispose();
  return {quote:selection?.quote??'',full:p.textContent,box:{x:box.x,y:box.y}};
 })
 assert.ok(long.quote.includes('实际圈选的位置😀'));assert.ok(long.quote.length<long.full.length/2);reports.push({case:'wrapped paragraph selects glyphs instead of whole node',quote:long.quote})
 for(const frame of [false,true]){
  await page.setContent('<div id="root"></div>');await page.addStyleTag({content:styles+'body{margin:0}.real-note-scroll article{padding:24px;font:18px/28px system-ui}'});await page.addScriptTag({content:script})
  const html='<style>body{margin:24px;font:18px/28px system-ui}p{margin:0 0 24px}</style><p>重复批注</p><div style="height:320px"></div><p id="target">重复批注</p><div style="height:1200px"></div>'
  await page.evaluate(({html,frame})=>window.mount(html,frame),{html,frame})
  await page.waitForFunction(frame=>frame?!!document.querySelector('iframe')?.contentDocument?.getElementById('target'):!!document.getElementById('target'),frame)
  await page.evaluate(frame=>{
   const host=document.querySelector('.real-note-scroll'),doc=frame?host.querySelector('iframe').contentDocument:document,target=doc.getElementById('target'),rect=target.firstChild.ownerDocument.createRange();rect.selectNodeContents(target.firstChild);const box=rect.getBoundingClientRect(),origin=frame?{left:0,top:0}:host.getBoundingClientRect();
   const center={x:box.left+box.width/2-origin.left,y:box.top+box.height/2-origin.top};
   window.setAnnotations([{id:'pin',quote:'重复批注',text:'批注',created:'',collapsed:true,mark:[{x:center.x-30,y:center.y-12},{x:center.x+30,y:center.y+12}]}]);
  },frame)
  await page.waitForSelector('.annotation-pin')
  const check=async(label)=>{
   await page.waitForTimeout(80)
   const delta=await page.evaluate(frame=>{
    const host=document.querySelector('.real-note-scroll'),f=host.querySelector('iframe'),doc=frame?f.contentDocument:document,r=doc.createRange();r.selectNodeContents(doc.getElementById('target').firstChild);const c=qa.rectsCenter([...r.getClientRects()]),pin=document.querySelector('.annotation-pin').getBoundingClientRect(),fr=f?.getBoundingClientRect(),scale=window.camera.current.scale;
    return {x:pin.x+pin.width/2-(frame?fr.left+c.x*scale:c.x),y:pin.y+pin.height/2-(frame?fr.top+c.y*scale:c.y)};
   },frame)
   assert.ok(Math.abs(delta.x)<1&&Math.abs(delta.y)<1,JSON.stringify({frame,label,delta}));reports.push({case:(frame?'HTML':'Markdown')+' '+label,delta})
  }
  await check('duplicate quote chooses circled occurrence')
  await page.evaluate(frame=>{const h=document.querySelector('.real-note-scroll');if(frame)h.querySelector('iframe').contentWindow.scrollTo(0,150);else h.scrollTo(0,150)},frame)
  await check('pin follows scroll')
  await page.evaluate(()=>{window.camera.current={scale:1.25,x:-20,y:-15};const h=document.querySelector('.real-note-scroll');h.style.transform='translate(-20px,-15px) scale(1.25)';h.dispatchEvent(new Event('note-canvas-change'))})
  await check('pin follows zoom and pan')
  await page.setViewportSize({width:360,height:780})
  await check('pin survives viewport resize')
  await page.evaluate(()=>window.setAnnotations(items=>items.map(item=>({...item,text:'updated after reflow'}))))
  await check('editing the annotation retains its text anchor')
  await page.screenshot({path:'artifacts/pin-'+(frame?'html':'markdown')+'.png'})
 }
 await page.setContent('<div id="root"></div>');await page.addStyleTag({content:styles+'body{margin:0}article{padding:24px;font:18px/28px monospace}'});await page.addScriptTag({content:script})
 await page.evaluate(()=>window.mount('<p id="legacy">'+('旧版曾把整段文字当作引用。'.repeat(8))+'实际圈选在本段末尾。</p><div style="height:1000px"></div>',false))
 await page.waitForSelector('#legacy')
 await page.evaluate(()=>{
  const node=document.getElementById('legacy').firstChild,r=document.createRange();r.setStart(node,node.length-10);r.setEnd(node,node.length);const b=[...r.getClientRects()].at(-1);window.legacyExpected={x:b.left+b.width/2,y:b.top+b.height/2};
  const mark=[{x:b.left-1,y:b.top-1},{x:b.right+1,y:b.top-1},{x:b.right+1,y:b.bottom+1},{x:b.left-1,y:b.bottom+1},{x:b.left-1,y:b.top-1}];window.legacyQuote=qa.circledText(node,mark).join('\n');
  window.setAnnotations([{id:'legacy',quote:node.textContent,text:'旧批注保留',created:'',collapsed:true,mark}]);
 })
 await page.waitForSelector('.annotation-pin');await page.waitForTimeout(80)
 const legacyDelta=await page.evaluate(()=>{const b=document.querySelector('.annotation-pin').getBoundingClientRect();return {x:b.x+b.width/2-window.legacyExpected.x,y:b.y+b.height/2-window.legacyExpected.y}})
 assert.ok(Math.abs(legacyDelta.x)<12&&Math.abs(legacyDelta.y)<2,JSON.stringify(legacyDelta));reports.push({case:'legacy whole-paragraph quote recovers the circled line',delta:legacyDelta})
 await page.setViewportSize({width:320,height:780});await page.waitForTimeout(80)
 await page.evaluate(()=>window.setAnnotations(items=>items.map(item=>({...item,text:'reflow then edit'}))));await page.waitForTimeout(80)
 const reflow=await page.evaluate(()=>{const range=qa.findQuoteRange(document.querySelector('article'),window.legacyQuote),point=qa.rectsCenter([...range.getClientRects()]),b=document.querySelector('.annotation-pin').getBoundingClientRect();return {x:b.x+b.width/2-point.x,y:b.y+b.height/2-point.y}})
 assert.ok(Math.abs(reflow.x)<1&&Math.abs(reflow.y)<1,JSON.stringify(reflow));reports.push({case:'recovered legacy text anchor follows paragraph reflow and editing',delta:reflow})
 mkdirSync('artifacts',{recursive:true});writeFileSync('artifacts/annotation-position-browser.json',JSON.stringify(reports,null,2)+'\n');console.log(JSON.stringify(reports,null,2))
}finally{await browser.close()}
