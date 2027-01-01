import { marked } from 'marked'
import DOMPurify from 'dompurify'

/* Full Markdown to safe HTML: CommonMark plus GitHub extras (tables, task
   lists, strikethrough and bare URL links). Single newlines become line
   breaks, like in a chat message. Discord `ansi` code blocks keep their
   colours. */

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

/* Discord ANSI colour codes: \x1b[0;1;36m. Only the codes Discord shows are
   mapped; anything else is ignored. Spans carry a class, never inline style. */
const ANSI_FG: Record<number, string> = {
  30: 'black',
  31: 'red',
  32: 'green',
  33: 'yellow',
  34: 'blue',
  35: 'magenta',
  36: 'cyan',
  37: 'white',
  90: 'bright-black',
  91: 'bright-red',
  92: 'bright-green',
  93: 'bright-yellow',
  94: 'bright-blue',
  95: 'bright-magenta',
  96: 'bright-cyan',
  97: 'bright-white',
}
const ANSI_BG: Record<number, string> = {
  40: 'black',
  41: 'red',
  42: 'green',
  43: 'yellow',
  44: 'blue',
  45: 'magenta',
  46: 'cyan',
  47: 'white',
}
const ANSI_RE = /\x1b\[([0-9;]*)m/g

function ansiFragment(text: string): DocumentFragment {
  const fragment = document.createDocumentFragment()
  let fg: string | null = null
  let bg: string | null = null
  let bold = false
  let dim = false
  let italic = false
  let underline = false

  const push = (chunk: string) => {
    if (!chunk) return
    const classes = ['ansi']
    if (fg) classes.push(`ansi-fg-${fg}`)
    if (bg) classes.push(`ansi-bg-${bg}`)
    if (bold) classes.push('ansi-bold')
    if (dim) classes.push('ansi-dim')
    if (italic) classes.push('ansi-italic')
    if (underline) classes.push('ansi-underline')
    const span = document.createElement('span')
    span.className = classes.join(' ')
    span.textContent = chunk
    fragment.appendChild(span)
  }

  let last = 0
  for (const match of text.matchAll(ANSI_RE)) {
    push(text.slice(last, match.index))
    last = (match.index ?? 0) + match[0].length
    const codes = (match[1] || '0').split(';').map((code) => Number(code || 0))
    for (const code of codes) {
      if (code === 0) {
        fg = null
        bg = null
        bold = false
        dim = false
        italic = false
        underline = false
      } else if (code === 1) bold = true
      else if (code === 2) dim = true
      else if (code === 3) italic = true
      else if (code === 4) underline = true
      else if (code === 22) {
        bold = false
        dim = false
      } else if (code === 23) italic = false
      else if (code === 24) underline = false
      else if (code === 39) fg = null
      else if (code === 49) bg = null
      else if (ANSI_FG[code]) fg = ANSI_FG[code]
      else if (ANSI_BG[code]) bg = ANSI_BG[code]
    }
  }
  push(text.slice(last))
  return fragment
}

/* Turn each <code class="language-ansi"> into coloured spans. The text is set
   with textContent, so nothing from the source is parsed as HTML. */
function paintAnsiBlocks(html: string): string {
  if (!html.includes('language-ansi')) return html
  const template = document.createElement('template')
  template.innerHTML = html
  for (const code of template.content.querySelectorAll('code.language-ansi')) {
    const raw = code.textContent ?? ''
    code.textContent = ''
    code.appendChild(ansiFragment(raw))
    code.closest('pre')?.classList.add('md-ansi-pre')
  }
  return template.innerHTML
}

export function renderMarkdown(source: string): string {
  ensureHook()
  const html = marked.parse(source, { async: false, gfm: true, breaks: true })
  const clean = DOMPurify.sanitize(html, {
    ADD_ATTR: ['target'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'form', 'object', 'embed'],
  })
  return paintAnsiBlocks(clean)
}
