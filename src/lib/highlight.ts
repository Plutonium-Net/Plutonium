/* Code coloring for the paste page. This module is loaded on demand, so the
   syntax highlighter stays out of the main app bundle. */
import hljs from 'highlight.js/lib/core'
import json from 'highlight.js/lib/languages/json'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import markdown from 'highlight.js/lib/languages/markdown'
import python from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'

hljs.registerLanguage('json', json)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('css', css)
hljs.registerLanguage('markdown', markdown)
hljs.registerLanguage('python', python)
hljs.registerLanguage('bash', bash)

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/* Highlight each line on its own, so every row is safe to wrap in a line
   number cell. Multi-line strings or comments may color less precisely, but
   the markup stays valid. */
export function highlightLines(content: string, language: string): string[] {
  const lines = content.split('\n')
  if (language === 'text' || !hljs.getLanguage(language)) return lines.map(escapeHtml)
  return lines.map((line) => {
    if (!line) return ''
    try {
      return hljs.highlight(line, { language, ignoreIllegals: true }).value
    } catch {
      return escapeHtml(line)
    }
  })
}
