import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const dir=mkdtempSync(join(tmpdir(),'cn-version-'))
const result=buildSync({stdin:{contents:`export {generatedHtml} from './src/services/artifacts';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';import Answer from './src/components/ChatAnswer';export const render=(streaming)=>renderToStaticMarkup(React.createElement(Answer,{streaming,content:'\\\`\\\`\\\`html\\n<html><body><p>产物</p></body></html>\\n\\\`\\\`\\\`',onSaveHtml:()=>{}}));`,loader:'tsx',resolveDir:fileURLToPath(new URL('..',import.meta.url))},bundle:true,jsx:'automatic',format:'cjs',platform:'node',write:false})
const file=join(dir,'api.cjs');writeFileSync(file,result.outputFiles[0].contents);const api=createRequire(import.meta.url)(file);rmSync(dir,{recursive:true,force:true})
test('dedicated generation accepts only one fully closed HTML document',()=>{
 assert.equal(api.generatedHtml('```html\n<html><body>完整</body></html>\n```'),'<html><body>完整</body></html>')
 for(const text of ['```html\n<html>partial','<html>raw</html>','```html\n<p>fragment</p>\n```','```html\n<html></html>\n```\n```html\n<html></html>\n```'])assert.throws(()=>api.generatedHtml(text),/完整/)
})
test('HTML save action is unavailable while the answer is streaming',()=>{
 assert.ok(api.render(false).includes('保存产物版本'));assert.ok(!api.render(true).includes('保存产物版本'))
})
