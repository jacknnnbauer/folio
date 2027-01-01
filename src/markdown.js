import MarkdownIt from 'markdown-it'
import cjkFriendly from 'markdown-it-cjk-friendly'
import { MarkdownSerializerState } from 'prosemirror-markdown'

/* ---------- Markdown → HTML the editor schema can read ---------- */

const md = new MarkdownIt({ html: true, linkify: false }).use(cjkFriendly)
// Addresses are kept exactly as written, so Chinese file names stay readable.
md.normalizeLink = (s) => s
const escapeHtml = md.utils.escapeHtml
const rawBlock = (text) => `<pre data-raw>${escapeHtml(text)}</pre>`
const rawInline = (text) => `<span data-raw>${escapeHtml(text)}</span>`

const RAW_INLINE = [
  /^\[\[[^[\]\n]+\]\]/, // [[wiki link]]
  /^\[\^[^\]\s]+\]/, // [^footnote]
  /^\[![A-Za-z]+\][+-]?/, // [!NOTE]
  /^\$\$[\s\S]+?\$\$/, // $$formula$$
  /^\$(?![\s$])(?:\\.|[^$\\\n])*?(?<![\s\\])\$(?!\d)/, // $formula$
]
md.inline.ruler.before('escape', 'raw', (state, silent) => {
  const c = state.src[state.pos]
  if (c !== '[' && c !== '$') return false
  const rest = state.src.slice(state.pos, state.posMax)
  const hit = RAW_INLINE.map((r) => rest.match(r)).find(Boolean)
  if (!hit) return false
  if (!silent) state.push('raw', '', 0).content = hit[0]
  state.pos += hit[0].length
  return true
})
md.renderer.rules.raw = (tokens, i) => rawInline(tokens[i].content)

// `[^1]: word` must not be swallowed as a link definition.
const reference = md.block.ruler.__rules__.find((r) => r.name === 'reference').fn
md.block.ruler.at('reference', (state, line, end, silent) =>
  state.src.startsWith('[^', state.bMarks[line] + state.tShift[line])
    ? false
    : reference(state, line, end, silent),
)

md.renderer.rules.softbreak = () => '<br data-soft>'
md.renderer.rules.hardbreak = () => '<br>'
// An image given a width; Markdown's own form has no room for one.
const IMG = /^<img(?:\s+(?:src|alt|title|width)="[^"]*")+\s*\/?>/i
md.renderer.rules.html_inline = (tokens, i) => {
  const src = tokens[i].content
  if (/^<br\s*\/?>$/i.test(src)) return '<br>'
  return IMG.test(src) ? src : rawInline(src)
}

const TOGGLE_TAG = /(<details(?:\s[^>]*)?>|<\/details\s*>|<summary(?:\s[^>]*)?>[\s\S]*?<\/summary\s*>)/i
md.renderer.rules.html_block = (tokens, i) => {
  const src = tokens[i].content
  if (/^\s*<(pre|script|style|textarea|!--)/i.test(src)) return rawBlock(src.replace(/\n+$/, ''))
  if (IMG.test(src)) return `<p>${md.renderInline(src.trim())}</p>`
  return src
    .split(TOGGLE_TAG)
    .map((part, n) => {
      if (n % 2 === 0) {
        const text = part.replace(/^\s*\n|\s+$/g, '')
        if (!text.trim()) return ''
        return text.includes('<') ? rawBlock(text) : `<p>${text.trim()}</p>`
      }
      if (/^<details/i.test(part)) return /\sopen\b/i.test(part) ? '<details open>' : '<details>'
      return part
    })
    .join('')
}

const TASK = /^\s*\[([ xX])\](?:\s+|$)/

/** Markdown body (no front matter) → HTML string for the editor. */
export function toHTML(source) {
  const doc = new DOMParser().parseFromString(md.render(source), 'text/html')

  // The parser ends every code block with a newline that is not part of the code.
  for (const code of doc.querySelectorAll('pre > code')) code.textContent = code.textContent.replace(/\n$/, '')

  for (const details of doc.querySelectorAll('details')) {
    const summary =
      [...details.children].find((c) => c.tagName === 'SUMMARY') ?? doc.createElement('summary')
    const body = doc.createElement('div')
    body.dataset.type = 'detailsContent'
    body.append(...[...details.childNodes].filter((n) => n !== summary))
    details.replaceChildren(summary, body)
  }

  for (const ul of [...doc.querySelectorAll('ul')]) {
    const taskText = (li) => {
      const first = li.firstElementChild?.tagName === 'P' ? li.firstElementChild.firstChild : li.firstChild
      return first?.nodeType === 3 && TASK.test(first.data) ? first : null
    }
    const items = [...ul.children]
    if (!items.some(taskText)) continue
    // A list may mix tasks and plain items; the editor wants them as separate lists.
    const lists = []
    for (const li of items) {
      const text = taskText(li)
      if (!lists.length || lists.at(-1).task !== !!text) {
        lists.push({ task: !!text, el: doc.createElement('ul') })
        if (text) lists.at(-1).el.dataset.type = 'taskList'
      }
      if (text) {
        li.dataset.type = 'taskItem'
        li.dataset.checked = String(text.data.match(TASK)[1] !== ' ')
        text.data = text.data.replace(TASK, '')
      }
      lists.at(-1).el.append(li)
    }
    ul.replaceWith(...lists.map((l) => l.el))
  }
  return doc.body.innerHTML
}

/** Splits off YAML front matter, which is carried along untouched. */
export function splitFrontMatter(text) {
  const m = text.match(/^---\n(?:[\s\S]*?\n)?---[ \t]*(?:\n+|$)/)
  return m ? [m[0], text.slice(m[0].length)] : ['', text]
}

/* ---------- Editor document → Markdown ---------- */

const PUNCT = /[\p{S}\p{P}]/u
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303f\uff00-\uffef\u2018-\u201d\u2026\u2014]/u

function patch(text, markup, from, to, insert) {
  const off = insert.length - (to - from)
  for (const m of markup) {
    if (m.from >= from) m.from += off
    if (m.to > to) m.to += off
  }
  return text.slice(0, from) + insert + text.slice(to)
}

// Adapted from prosemirror-markdown (MIT). The original pads `**“你好”**世界` with a
// space so strict parsers accept it; here Chinese text is never given stray spaces.
function placeMarks({ text, markup }) {
  for (let i = 0; i < markup.length; ) {
    let { from, to, open, expel } = markup[i++]
    if (!expel) {
      if (open && text[from] === '[' && text[from - 1] === '!' && text[from - 2] !== '\\')
        text = patch(text, markup, from - 1, from - 1, '\\')
      continue
    }
    while (i < markup.length && markup[i].from === to && markup[i].expel && markup[i].open === open)
      to = markup[i++].to
    const before = from ? text[from - 1] : ' '
    const after = to === text.length ? ' ' : text[to]
    const space = (c) => /\s/.test(c)
    const cjk = CJK.test(before) || CJK.test(after)
    if (open && (space(after) || (PUNCT.test(after) && !space(before) && !PUNCT.test(before) && !cjk))) {
      for (let j = i; j < markup.length && markup[j].from === to; j++) to = markup[j].to
      let end = to
      while (end < text.length && space(text[end])) end++
      const gap = text.slice(to, end)
      if (gap) text = patch(text, markup, to, end, '')
      text = patch(text, markup, from, from, gap || ' ')
    } else if (!open && (space(before) || (PUNCT.test(before) && !space(after) && !PUNCT.test(after) && !cjk))) {
      for (let j = i - 1; j > 0 && markup[j - 1].to === from; j--) from = markup[j - 1].from
      let start = from
      while (start > 0 && space(text[start - 1])) start--
      const gap = text.slice(start, from)
      text = patch(text, markup, to, to, gap || ' ')
      if (gap) text = patch(text, markup, start, from, '')
    }
  }
  // Marks left with nothing inside are dropped.
  for (let i = 0; i < markup.length - 1; i++) {
    const a = markup[i]
    const b = markup[i + 1]
    if (a.open && !b.open && a.to === b.from) {
      const [start, end] = [a.from, b.to]
      markup.splice(i, 2)
      return placeMarks({ text: patch(text, markup, start, end, ''), markup })
    }
  }
  return text
}

class State extends MarkdownSerializerState {
  endInline() {
    const inline = this.inlineContext
    this.inlineContext = null
    this.text(placeMarks(inline), false)
  }
  esc(str, startOfLine = false) {
    let out = super.esc(str, startOfLine)
      .replace(/<(?=[a-zA-Z/!?])/g, '\\<')
      .replace(/&(?=#?\w+;)/g, '\\&')
      .replace(/\$/g, '\\$')
    if (startOfLine) out = out.replace(/^(\s*)(=+\s*)$/, '$1\\$2').replace(/^(\s*\d+)\)(\s|$)/, '$1\\)$2')
    if (this.inTable) out = out.replace(/\|/g, '\\|')
    return out
  }
}

const ticks = (s) => '`'.repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length)) + 1)
const fenceFor = (s) => '`'.repeat(Math.max(3, ...(s.match(/`{3,}/g) ?? []).map((r) => r.length + 1)))
const url = (s) => (/[\s<>]/.test(s) ? `<${s.replace(/[<>\n]/g, encodeURIComponent)}>` : s.replace(/[()]/g, '\\$&'))
const title = (s) => (s ? ` "${s.replace(/"/g, '\\"')}"` : '')

function isBareUrl(mark, parent, index) {
  const node = parent.child(index)
  return (
    !mark.attrs.title && /^\w+:[^\s<>]*$/.test(mark.attrs.href) && node.text === mark.attrs.href &&
    node.marks.length === 1 &&
    (index === parent.childCount - 1 || !mark.isInSet(parent.child(index + 1).marks))
  )
}

// Markdown inside <summary> is not parsed, so titles are written as inline HTML.
const HTML_TAG = { bold: 'strong', italic: 'em', strike: 's', code: 'code' }
function inlineHTML(node) {
  let out = ''
  node.forEach((child) => {
    let s = escapeHtml(child.text ?? '')
    for (const mark of [...child.marks].reverse()) {
      if (mark.type.name === 'link') s = `<a href="${escapeHtml(mark.attrs.href)}">${s}</a>`
      else if (HTML_TAG[mark.type.name]) s = `<${HTML_TAG[mark.type.name]}>${s}</${HTML_TAG[mark.type.name]}>`
    }
    out += s
  })
  return out
}

const verbatim = (state, node, text) => {
  state.text(text, false)
  state.closeBlock(node)
}

const nodes = {
  paragraph(state, node, parent) {
    // Blank lines have no Markdown form, but an empty list item still needs its bullet.
    if (!node.childCount && !/Item$/.test(parent.type.name)) return
    if (!node.childCount) state.write()
    state.renderInline(node)
    state.closeBlock(node)
  },
  heading(state, node) {
    state.write('#'.repeat(node.attrs.level) + ' ')
    state.renderInline(node, false)
    state.closeBlock(node)
  },
  blockquote(state, node) {
    state.wrapBlock('> ', null, node, () => state.renderContent(node))
  },
  codeBlock(state, node) {
    const fence = fenceFor(node.textContent)
    verbatim(state, node, `${fence}${node.attrs.language ?? ''}\n${node.textContent}\n${fence}`)
  },
  horizontalRule: (state, node) => verbatim(state, node, '---'),
  bulletList: (state, node) => state.renderList(node, '  ', () => '- '),
  taskList: (state, node) => state.renderList(node, '  ', () => '- '),
  orderedList(state, node) {
    const start = node.attrs.start ?? 1
    const width = String(start + node.childCount - 1).length
    state.renderList(node, ' '.repeat(width + 2), (i) => `${start + i}. `.padEnd(width + 2))
  },
  listItem: (state, node) => state.renderContent(node),
  taskItem(state, node) {
    state.write(node.attrs.checked ? '[x] ' : '[ ] ')
    state.renderContent(node)
  },
  details(state, node) {
    state.write(node.attrs.open ? '<details open>\n' : '<details>\n')
    state.write(`<summary>${inlineHTML(node.child(0))}</summary>`)
    state.closeBlock(node)
    // Blank lines around the body are what lets Markdown inside it render.
    const { inTightList } = state
    state.inTightList = false
    state.renderContent(node.child(1))
    state.inTightList = inTightList
    state.closed = node
    state.write('</details>')
    state.closeBlock(node)
  },
  table(state, node) {
    state.inTable = true
    node.forEach((row, _, r) => {
      state.write('|')
      row.forEach((cell) => {
        state.write(' ')
        cell.forEach((p) => state.renderInline(p, false))
        state.write(' |')
      })
      if (r < node.childCount - 1 || r === 0) state.ensureNewLine()
      if (r === 0) {
        const rule = []
        row.forEach((cell) => {
          const a = cell.attrs.align
          rule.push(a === 'center' ? ':---:' : a === 'right' ? '---:' : a === 'left' ? ':---' : '---')
        })
        state.write(`| ${rule.join(' | ')} |`)
        if (node.childCount > 1) state.ensureNewLine()
      }
    })
    state.inTable = false
    state.closeBlock(node)
  },
  rawBlock: (state, node) => verbatim(state, node, node.attrs.text),
  rawInline: (state, node) => state.text(node.attrs.text, false),
  image: (state, node) => {
    const { src, alt, title: t, width } = node.attrs
    if (width) {
      const parts = { src, alt: alt ?? '', title: t, width }
      const list = Object.entries(parts).filter(([, v]) => v != null).map(([k, v]) => ` ${k}="${escapeHtml(String(v))}"`)
      return state.write(`<img${list.join('')}>`)
    }
    state.write(`![${state.esc(node.attrs.alt ?? '')}](${url(node.attrs.src ?? '')}${title(node.attrs.title)})`)
  },
  hardBreak(state, node, parent, index) {
    if (state.inTable) return state.write('<br>')
    if (parent.type.name === 'heading') return state.write(' ')
    for (let i = index + 1; i < parent.childCount; i++)
      if (parent.child(i).type !== node.type) return state.write(node.attrs.soft ? '\n' : '\\\n')
  },
  text(state, node, parent, index) {
    if (state.inAutolink) return state.text(node.text, false)
    const lineStart = index > 0 && parent.child(index - 1).type.name === 'hardBreak'
    if (lineStart) state.write(state.esc(node.text, true))
    else state.text(node.text)
  },
}

const emphasis = (s) => ({ open: s, close: s, mixable: true, expelEnclosingWhitespace: true })
const codeMark = (side) => (_state, _mark, parent, index) => {
  const { text } = parent.child(side < 0 ? index : index - 1)
  const pad = /^`|`$/.test(text) || (/^ .* $/.test(text) && text.trim()) ? ' ' : ''
  return side < 0 ? ticks(text) + pad : pad + ticks(text)
}
const marks = {
  bold: emphasis('**'),
  italic: emphasis('*'),
  strike: emphasis('~~'),
  code: { open: codeMark(-1), close: codeMark(1), escape: false },
  link: {
    open(state, mark, parent, index) {
      state.inAutolink = isBareUrl(mark, parent, index)
      return state.inAutolink ? '<' : '['
    },
    close(state, mark) {
      const auto = state.inAutolink
      state.inAutolink = undefined
      return auto ? '>' : `](${url(mark.attrs.href)}${title(mark.attrs.title)})`
    },
    mixable: true,
  },
}

/** Editor document node → Markdown, ending in a single newline. */
export function toMarkdown(doc) {
  const state = new State(nodes, marks, { tightLists: true, hardBreakNodeName: 'hardBreak' })
  state.renderContent(doc)
  const out = state.out.replace(/\s+$/, '')
  return out ? out + '\n' : ''
}
