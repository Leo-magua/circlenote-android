/** Clipboard fallback for the phone's HTTP Tailscale address. */
export async function copyChatText(text: string): Promise<void> {
  if(window.isSecureContext&&navigator.clipboard) {
    try {await navigator.clipboard.writeText(text);return} catch { /* Try a user-gesture fallback. */ }
  }
  const previous=document.activeElement as HTMLElement|null
  const field=document.createElement('textarea');field.value=text;field.readOnly=true
  field.style.cssText='position:fixed;top:0;left:-9999px';document.body.append(field)
  try {field.select();if(!document.execCommand('copy'))throw new Error('当前浏览器无法复制，请选择文本复制。')}
  finally {field.remove();previous?.focus({preventScroll:true})}
}
export function chatLink(value: string): string {
  try {const url=new URL(value);return ['https:','http:','mailto:'].includes(url.protocol)&&!url.username&&!url.password?url.href:''} catch {return ''}
}

interface MarkdownNode { type:string; value?:string; children?:MarkdownNode[] }
/** Keep unfenced HTML visible as literal text instead of executing or dropping it. */
export function remarkLiteralHtml() {
  return (tree:MarkdownNode)=>{
    function walk(node:MarkdownNode) {if(node.type==='html')node.type='text';node.children?.forEach(walk)}
    walk(tree)
  }
}
