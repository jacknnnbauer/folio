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
  if (tokens[i].meta?.mark) return src
  return IMG.test(src) ? src : rawInline(src)
}

// Bold, italic and struck text written as tags is the same thing as its Markdown form.
md.core.ruler.push('tags', ({ tokens }) => {
  for (const { children } of tokens) {
    const open = []
    for (const t of children ?? []) {
      const [, end, name] = (t.type === 'html_inline' && t.content.match(/^<(\/?)(strong|em|del|s|b|i)>$/i)) || []
      if (!name) continue
      if (!end) open.push([name.toLowerCase(), t])
      else if (open.at(-1)?.[0] === name.toLowerCase()) open.pop()[1].meta = t.meta = { mark: true }
    }
  }
})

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
        // The editor takes a task's text from the first <div> in it, which must not be one inside a toggle.
        const body = doc.createElement('div')
        body.append(...li.childNodes)
        li.append(body)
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

function patch(text, markup, from, to, insert) {
  const off = insert.length - (to - from)
  for (const m of markup) {
    if (m.from >= from) m.from += off
    if (m.to > to) m.to += off
  }
  return text.slice(0, from) + insert + text.slice(to)
}

const escaped = (text, i) => text.slice(0, i).match(/\\*$/)[0].length % 2 === 1

// Moves spaces out of emphasis: `**粗 **字` is not bold, `**粗** 字` is. Adapted from prosemirror-markdown (MIT).
function placeMarks(inline) {
  let { text } = inline
  const { markup } = inline
  const space = (c) => /\s/.test(c)
  for (let i = 0; i < markup.length; ) {
    let { from, to, open, expel } = markup[i++]
    if (!expel) continue
    while (i < markup.length && markup[i].from === to && markup[i].expel && markup[i].open === open)
      to = markup[i++].to
    if (open && to < text.length && space(text[to])) {
      for (let j = i; j < markup.length && markup[j].from === to; j++) to = markup[j].to
      let end = to
      while (end < text.length && space(text[end])) end++
      const gap = text.slice(to, end)
      text = patch(text, markup, to, end, '')
      text = patch(text, markup, from, from, gap)
    } else if (!open && from && space(text[from - 1])) {
      for (let j = i - 1; j > 0 && markup[j - 1].to === from; j--) from = markup[j - 1].from
      let start = from
      while (start > 0 && space(text[start - 1])) start--
      const gap = text.slice(start, from)
      text = patch(text, markup, to, to, gap)
      text = patch(text, markup, start, from, '')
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
  for (const m of markup)
    if (m.open && text[m.from] === '[' && text[m.from - 1] === '!' && !escaped(text, m.from - 1)) text = patch(text, markup, m.from - 1, m.from - 1, '\\')
  return spellOut(text, markup)
}

// `说**“好。”**然后` is bold here, but GitHub and other strict readers show the stars: they only
// see emphasis where the characters on both sides allow it. Those few places use tags, which all of them read.
const TAG = { '**': 'strong', '*': 'em', '~~': 'del' }
const PUNCT_OLD = /[!-/:-@[-`{-~\p{P}]/u // before CommonMark 0.31 symbols such as 😀 and ＋ did not count
const PUNCT_MARKED = /(?!~)[\p{S}\p{P}]/u // and some programs leave out ~
function spellOut(text, markup) {
  const pairs = []
  const waiting = []
  for (const m of markup) {
    m.word = text.slice(m.from, m.to)
    if (!TAG[m.word]) continue
    if (m.open) waiting.push(m)
    else pairs.push([waiting.splice(waiting.findLastIndex((w) => w.word === m.word), 1)[0], m])
  }
  const reads = (m) => {
    const c = text[m.from]
    let [s, e] = [m.from, m.to]
    while (text[s - 1] === c && !escaped(text, s - 1)) s--
    while (text[e] === c) e++
    // One run of stars may not both close and open.
    if (markup.some((o) => TAG[o.word] && !o.tag && o.from >= s && o.to <= e && o.open !== m.open)) return false
    const before = [...text.slice(Math.max(0, s - 2), s)].pop() ?? ' '
    const after = [...text.slice(e, e + 2)][0] ?? ' '
    const [inside, outside] = m.open ? [after, before] : [before, after]
    return [PUNCT, PUNCT_OLD, PUNCT_MARKED].every((p) => !/\s/.test(inside) && (!p.test(inside) || /\s/.test(outside) || p.test(outside)))
  }
  for (let i = 0; i < pairs.length; i++) {
    const pair = pairs[i]
    if (pair[0].tag || pair.every(reads)) continue
    for (const m of pair) {
      const { from, to } = m
      const tag = `<${m.open ? '' : '/'}${TAG[m.word]}>`
      text = patch(text, markup, from, to, tag)
      Object.assign(m, { from, to: from + tag.length, tag })
    }
    i = -1 // its neighbours now stand next to a tag
  }
  return text
}

class State extends MarkdownSerializerState {
  endInline() {
    const inline = this.inlineContext
    this.inlineContext = null
    // Spaces at either end of a line mean nothing, except two before a break, which ask for it.
    const text = placeMarks(inline).replace(/[ \t]*([\n\u2028])[ \t]*/g, '$1').replace(/^[ \t]+|[ \t\n\u2028]+$/g, '')
    this.text(text.replace(/\u2028/g, '  \n'), false)
  }
  text(text, escape = true) {
    // Inside a table `|` ends the cell, even in code.
    super.text(!escape && this.inTable && this.inlineContext ? text.replace(/\|/g, '\\|') : text, escape)
  }
  esc(str, startOfLine = false) {
    const one = str.replace(/[ \t]+/g, ' ')
    let out = super.esc(startOfLine ? one.replace(/^ /, '') : one, startOfLine)
      .replace(/<(?=[a-zA-Z/!?])/g, '\\<')
      .replace(/&(?=#?\w+;)/g, '\\&')
      .replace(/\$/g, '\\$')
    if (startOfLine) out = out.replace(/^(\s*)(=+\s*)$/, '$1\\$2').replace(/^(\s*\d+)([.)])(\s|$)/, '$1\\$2$3').replace(/^\+$/, '\\+')
    if (this.inTable) out = out.replace(/\|/g, '\\|')
    return out
  }
}

const ticks = (s) => '`'.repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length)) + 1)
const fenceFor = (s) => '`'.repeat(Math.max(3, ...(s.match(/`{3,}/g) ?? []).map((r) => r.length + 1)))
const url = (s) => s.replace(/[\s<>|]/g, encodeURIComponent).replace(/[()]/g, '\\$&')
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
    let s = escapeHtml(child.text ?? '').replace(/[ \t]+/g, ' ')
    for (const mark of [...child.marks].reverse()) {
      if (mark.type.name === 'link') s = `<a href="${escapeHtml(mark.attrs.href)}">${s}</a>`
      else if (HTML_TAG[mark.type.name]) s = `<${HTML_TAG[mark.type.name]}>${s}</${HTML_TAG[mark.type.name]}>`
    }
    out += s
  })
  return out.replace(/^((?:<[^/][^>]*>)*)\s+/, '$1').replace(/\s+((?:<\/\w+>)*)$/, '$1')
}

const verbatim = (state, node, text) => {
  state.text(text, false)
  state.closeBlock(node)
}

// HTML such as a toggle only ends at a blank line.
const afterHTML = (state) => /^(details|rawBlock)$/.test(state.closed?.type.name) && state.flushClose(2)

// Two lists with dashes, one under the other, are a single list to every reader.
function dashes(state, node) {
  afterHTML(state)
  if (/^(bullet|task)List$/.test(state.closed?.type.name)) state.flushClose(1)
  state.renderList(node, '  ', () => '- ')
}

const nodes = {
  paragraph(state, node, parent) {
    // Blank lines have no Markdown form, but an empty list item still needs its bullet.
    const empty = !node.content.content.some((n) => (n.isText ? /\S/.test(n.text) : n.type.name !== 'hardBreak'))
    if (empty && !/Item$/.test(parent.type.name)) return
    if (empty) state.write()
    else state.renderInline(node)
    state.closeBlock(node)
  },
  heading(state, node) {
    state.write('#'.repeat(node.attrs.level) + ' ')
    const start = state.out.length
    state.renderInline(node, false)
    // A `#` at the very end would be read as part of the heading mark.
    state.out = state.out.slice(0, start) + state.out.slice(start).replace(/(^|\s)(#+)$/, '$1\\$2')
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
  bulletList: dashes,
  taskList: dashes,
  orderedList(state, node) {
    // Each item is indented by its own number, so a tenth item changes nothing in the first nine.
    const start = node.attrs.start ?? 1
    // Only a list that starts at 1 may follow a line of text directly.
    afterHTML(state)
    const last = state.closed
    if (last?.type === node.type && last.attrs.start + last.childCount === start) state.flushClose(1)
    else if (start !== 1 && last) state.flushClose(2)
    const { wrapBlock } = state
    state.wrapBlock = (_, first, ...rest) => {
      delete state.wrapBlock
      wrapBlock.call(state, ' '.repeat(first.length), first, ...rest)
      state.wrapBlock = own
    }
    const own = state.wrapBlock
    state.renderList(node, '', (i) => `${start + i}. `)
    delete state.wrapBlock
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
      return state.write(`<img${list.join('')}>`.replace(/\|/g, '&#124;'))
    }
    state.write(`![${state.esc(node.attrs.alt ?? '')}](${url(node.attrs.src ?? '')}${title(node.attrs.title)})`)
  },
  hardBreak(state, node, parent, index) {
    if (state.inTable) return state.write('<br>')
    if (parent.type.name === 'heading') return state.write(' ')
    for (let i = index + 1; i < parent.childCount; i++)
      if (parent.child(i).type !== node.type) return state.write(node.attrs.soft ? '\n' : '\u2028')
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
    expelEnclosingWhitespace: true,
  },
}

/** Editor document node → Markdown, ending in a single newline. */
export function toMarkdown(doc) {
  const state = new State(nodes, marks, { tightLists: true, hardBreakNodeName: 'hardBreak' })
  state.renderContent(doc)
  const out = state.out.replace(/\s+$/, '')
  return out ? out + '\n' : ''
}
