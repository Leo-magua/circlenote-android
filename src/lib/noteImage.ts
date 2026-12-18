export const MAX_IMAGE_NOTE_BYTES = 2 * 1024 * 1024
const MAX_IMAGE_BYTES = 512 * 1024

/** Store the image in the note so it survives export, copying and offline reading. */
export async function prepareNoteImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件。')
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('请选择小于 20 MB 的图片。')
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    try { await image.decode() } catch { throw new Error('无法读取这张图片，请转换为 PNG、JPEG 或 WebP 后重试。') }
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
    if (scale === 1 && file.size <= MAX_IMAGE_BYTES && /image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('图片读取失败，请重试。'))
        reader.readAsDataURL(file)
      })
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('当前设备无法处理图片。')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    for (const quality of [.88, .72, .5, .3]) {
      const data = canvas.toDataURL('image/webp', quality)
      if (data.length <= MAX_IMAGE_BYTES * 4 / 3 + 100) return data
    }
    throw new Error('图片压缩后仍然过大，请裁剪后重试。')
  } finally { URL.revokeObjectURL(url) }
}

export function insertNoteImage(content: string, format: string, data: string, name: string, start: number, end: number) {
  if (!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(data)) throw new Error('图片数据无效。')
  const label = name.replace(/\.[^.]+$/, '').replace(/[\r\n]/g, ' ').slice(0, 120) || '图片'
  const html = format === '.html'
  const escaped = html ? label.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!)) : label.replace(/[\\[\]]/g, '\\$&')
  const image = html ? `<img src="${data}" alt="${escaped}" style="max-width:100%;height:auto" />` : `![${escaped}](${data})`
  let from = Math.max(0, Math.min(content.length, start)), to = Math.max(from, Math.min(content.length, end))
  // A caret at the end of a full HTML file means append to its body.
  const bodyEnd = html ? content.search(/<\/body\s*>/i) : -1
  if (bodyEnd >= 0 && from === content.length && to === from) from = to = bodyEnd
  const before = content.slice(0, from), after = content.slice(to)
  const insertion = `${before && !before.endsWith('\n\n') ? before.endsWith('\n') ? '\n' : '\n\n' : ''}${image}${after.startsWith('\n') ? '\n' : '\n\n'}`
  const next = before + insertion + after
  if (new TextEncoder().encode(next).length > MAX_IMAGE_NOTE_BYTES) throw new Error('插入后笔记超过 2 MB，请减少图片数量或缩小图片。')
  return { content: next, cursor: before.length + insertion.length }
}
