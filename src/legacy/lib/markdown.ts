import { marked } from 'marked'
import DOMPurify from 'dompurify'

/* Full Markdown to safe HTML: CommonMark plus GitHub extras (tables, task
   lists, strikethrough and bare URL links). Single newlines become line
   breaks, like in a chat message. */

marked.use({
  gfm: true,
  breaks: true,
})

let hooked = false

function ensureHook() {
  if (hooked) return
  hooked = true
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.tagName !== 'A') return
    const href = node.getAttribute('href')
    if (!href || href.startsWith('#')) return
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  })
}

export function renderMarkdown(source: string): string {
  ensureHook()
  const html = marked.parse(source, { async: false, gfm: true, breaks: true })
  return DOMPurify.sanitize(html, {
    ADD_ATTR: ['target'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'form', 'object', 'embed'],
  })
}
