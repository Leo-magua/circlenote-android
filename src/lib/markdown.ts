import type { Block } from '../types'

export function blocksToMarkdown(blocks: Block[]): string {
  return blocks.filter((block) => !block.deleted).map((block) => {
    switch (block.type) {
      case 'h1': return `# ${block.text}`
      case 'h2': return `## ${block.text}`
      case 'li': return `- ${block.text}`
      case 'tr': return `- ${(block.cells ?? []).join(' · ')}`
      default: return block.text
    }
  }).join('\n\n') + '\n'
}

export function downloadMarkdown(title: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/markdown;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${title.replace(/[\\/:*?"<>|]/g, '-')}.md`
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
