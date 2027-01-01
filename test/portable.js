// Does a file mean the same thing in other software? Random documents are written out,
// read by two other parsers (micromark follows GitHub's rules; marked is used by many apps),
// and compared with what the editor shows: text, formatting, line breaks and structure.
import { Editor } from '@tiptap/core'
import { micromark } from 'micromark'
import { gfm, gfmHtml } from 'micromark-extension-gfm'
import { marked } from 'marked'
import { baseExtensions } from '../src/schema.js'
import { toHTML, toMarkdown } from '../src/markdown.js'

const editor = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions: baseExtensions() })
const MARK = { STRONG: 'b', B: 'b', EM: 'i', I: 'i', DEL: 's', S: 's' }
const BLOCK = /^(P|H\d|UL|OL|LI|BLOCKQUOTE|PRE|TABLE|DETAILS|SUMMARY|HR|DIV)$/

/** HTML → a plain outline. Every character carries its marks; runs of spaces count as one. */
function outline(root) {
  const inline = (nodes) => {
    const out = []
    const go = (n, marks) => {
      if (n.nodeType === 3) for (const c of n.data) out.push(/\s/.test(c) ? ' ' : c + marks.join(''))
      else if (n.tagName === 'BR') out.push('\n')
      else if (n.tagName === 'IMG') out.push(`<${decodeURI(n.getAttribute('src'))}|${n.alt}|${n.title}|${n.getAttribute('width') ?? ''}>`)
      else if (n.tagName === 'INPUT') out.push(n.checked ? '☑' : '☐')
      else if (n.tagName === 'A' && n.getAttribute('href').replace(/^(http:\/\/|mailto:)/, '') === n.textContent.replace(/^http:\/\//, '')) n.childNodes.forEach((x) => go(x, marks)) // a bare address
      else if (n.nodeType === 1) {
        const m = MARK[n.tagName] ?? (n.tagName === 'CODE' ? 'c' : n.tagName === 'A' ? `{${decodeURI(n.getAttribute('href'))}}` : '')
        for (const x of n.childNodes) go(x, m && !marks.includes(m) ? [...marks, m].sort() : marks)
      }
    }
    nodes.forEach((n) => go(n, []))
    return out.filter((c, i) => c !== ' ' || (i && i < out.length - 1 && !/^[ \n☑☐]$/.test(out[i - 1]) && out[i + 1] !== '\n')).join('\u200b').replace(/(\u200b )+(?=\u200b\n)/g, '').replace(/(\u200b?[ \n])+$/, '')
  }
  const blocks = (el) => {
    const out = []
    let loose = []
    const flush = () => {
      const t = inline(loose)
      if (t) out.push(t)
      loose = []
    }
    for (const n of el.childNodes) {
      if (!BLOCK.test(n.tagName ?? '')) loose.push(n)
      else {
        flush()
        if (n.tagName === 'P') out.push(...blocks(n))
        else if (/^(H\d|SUMMARY)$/.test(n.tagName)) out.push([n.tagName, inline([...n.childNodes])])
        else if (n.tagName === 'DIV') out.push(...blocks(n))
        else if (n.tagName === 'PRE') out.push(['PRE', n.querySelector('code')?.className || '', n.textContent.replace(/\n$/, '')])
        else if (n.tagName === 'TABLE') out.push(['TABLE', ...[...n.rows].map((r) => [...r.cells].map((c) => `${c.align || c.style.textAlign}:${inline([...c.childNodes])}`))])
        else if (n.tagName === 'LI') {
          out.push(['LI', ...blocks(n)])
        } else out.push([n.tagName + (n.open ? '+' : '') + (n.tagName === 'OL' ? n.getAttribute('start') ?? 1 : ''), ...blocks(n)])
      }
    }
    flush()
    // Two lists of the same kind side by side are one list to every other program.
    return out.reduce((all, b) => {
      const last = all.at(-1)
      if (Array.isArray(b) && Array.isArray(last) && /^(UL|OL)/.test(b[0]) && b[0].slice(0, 2) === last[0].slice(0, 2)) last.push(...b.slice(1))
      else all.push(b)
      return all
    }, [])
  }
  return blocks(root)
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
/** What the editor shows, as plain HTML. */
function shown(n) {
  const kids = () => (n.content ?? []).map(shown).join('')
  const a = n.attrs ?? {}
  const tag = (t, attrs = '') => `<${t}${attrs}>${kids()}</${t}>`
  switch (n.type) {
    case 'text': return (n.marks ?? []).reduceRight((s, m) => {
      const t = { bold: 'strong', italic: 'em', strike: 's', code: 'code', link: 'a' }[m.type]
      return `<${t}${t === 'a' ? ` href="${esc(m.attrs.href)}"` : ''}>${s}</${t}>`
    }, esc(n.text))
    case 'hardBreak': return '<br>'
    case 'image': return `<img src="${esc(a.src)}" alt="${esc(a.alt ?? '')}" title="${esc(a.title ?? '')}"${a.width ? ` width="${a.width}"` : ''}>`
    case 'heading': return tag(`h${a.level}`)
    case 'codeBlock': return `<pre><code${a.language ? ` class="language-${a.language}"` : ''}>${kids()}</code></pre>`
    case 'horizontalRule': return '<hr>'
    case 'taskItem': return `<li>${kids().replace(/^(<p>)?/, `$1<input type="checkbox"${a.checked ? ' checked' : ''}>`)}</li>`
    case 'details': return tag('details', a.open ? ' open' : '')
    case 'tableCell': case 'tableHeader': return tag('td', a.align ? ` align="${a.align}"` : '')
    default: return tag({ doc: 'div', paragraph: 'p', blockquote: 'blockquote', bulletList: 'ul', taskList: 'ul', orderedList: 'ol', listItem: 'li', detailsSummary: 'summary', detailsContent: 'div', table: 'table', tableRow: 'tr' }[n.type],
      n.type === 'orderedList' ? ` start="${a.start ?? 1}"` : '')
  }
}
const read = (html) => {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  return JSON.stringify(outline(doc.body))
}
const READERS = {
  'GitHub（micromark）': (s) => micromark(s, { allowDangerousHtml: true, allowDangerousProtocol: true, extensions: [gfm()], htmlExtensions: [gfmHtml()] }),
  marked: (s) => marked.parse(s, { gfm: true }),
}

/* ---------- random documents ---------- */

let seed
const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), Math.floor((seed / 0x80000000) * n))
const pick = (list) => list[rnd(list.length)]
const WORDS = ['你好', '世界', '“引用”', '《书》', '，', '。', '：', '（注）', '……', '——', 'word', 'a_b_c', ' ', ' ', '!', '(x)', '"q"', "it's", '3', '*', '_', '#', '~', '`', '[', ']', '<b>', '&amp;', '$5', '|', '\\', '-', '+', '1.', '2)', '>', '=', ':', ' https://a.com/x ', '😀', '+1']
const MARKS = ['bold', 'italic', 'strike', 'link']
function inline({ breaks = true, pictures = true } = {}) {
  const out = []
  for (let i = 0, n = 1 + rnd(5); i < n; i++) {
    if (breaks && i && rnd(12) === 0) out.push({ type: 'hardBreak' })
    if (pictures && rnd(25) === 0) out.push({ type: 'image', attrs: { src: pick(['a.png', 'assets/图 1.png', 'a(1).png']), alt: pick(['', '说明', 'a]b']), title: null, width: pick([null, 240]) } })
    let text = Array.from({ length: 1 + rnd(3) }, () => pick(WORDS)).join('')
    const marks = rnd(2) ? [] : rnd(6) === 0 ? [{ type: 'code' }] : MARKS.filter(() => rnd(4) === 0).map((type) => (type === 'link' ? { type, attrs: { href: pick(['https://a.com/x_y', 'https://a.com/中文(1)', 'b.md']) } } : { type }))
    const trim = marks.some((m) => /code|link/.test(m.type)) || / $/.test(out.at(-1)?.text ?? ' ')
    if (marks.length) text = text.replace(/https:\S+/g, 'x')
    if (!text.trim()) marks.length = 0
    out.push({ type: 'text', text: trim ? (marks.length ? text.trim().replace(/ +/g, ' ') : text.trimStart()) || 'x' : text, marks })
  }
  return out
}
const para = () => ({ type: 'paragraph', content: inline() })
const many = (f, n) => Array.from({ length: 1 + rnd(n) }, f)
function block(depth) {
  const inside = () => [para(), ...(depth ? many(() => block(depth - 1), 2).filter(() => rnd(2)) : [])]
  const kinds = {
    p: para, h: () => ({ type: 'heading', attrs: { level: 1 + rnd(6) }, content: inline({ breaks: false }) }),
    ul: () => ({ type: 'bulletList', content: many(() => ({ type: 'listItem', content: inside() }), 3) }),
    ol: () => ({ type: 'orderedList', attrs: { start: pick([1, 1, 3, 9]) }, content: many(() => ({ type: 'listItem', content: inside() }), 4) }),
    task: () => ({ type: 'taskList', content: many(() => ({ type: 'taskItem', attrs: { checked: !!rnd(2) }, content: inside() }), 3) }),
    quote: () => ({ type: 'blockquote', content: inside() }),
    code: () => ({ type: 'codeBlock', attrs: { language: pick([null, 'js']) }, content: [{ type: 'text', text: pick(['a', '```\nx', '  缩进\n\n<b>', '**x**']) }] }),
    hr: () => ({ type: 'horizontalRule' }),
    details: () => ({ type: 'details', attrs: { open: !!rnd(2) }, content: [{ type: 'detailsSummary', content: inline({ breaks: false, pictures: false }) }, { type: 'detailsContent', content: inside() }] }),
    table: () => {
      const cols = 1 + rnd(3)
      const aligns = Array.from({ length: cols }, () => pick([null, 'left', 'center', 'right']))
      const row = (type) => ({ type: 'tableRow', content: aligns.map((align) => ({ type, attrs: { align }, content: [para()] })) })
      return { type: 'table', content: [row('tableHeader'), ...many(() => row('tableCell'), 2)] }
    },
  }
  return kinds[pick(['p', 'p', 'p', 'h', 'ul', 'ol', 'task', 'quote', 'code', 'hr', 'details', 'table'])]()
}

window.portable = (from, to, depth = 1) => {
  const bad = []
  for (let n = from; n < to; n++) {
    seed = n * 7919 + 1
    for (let i = 0; i < 5; i++) rnd(2)
    const json = { type: 'doc', content: many(() => block(depth), 2) }
    // The editor keeps marks in one fixed order; so do these.
    const rank = Object.keys(editor.schema.marks)
    const tidy = (x) => (x.marks?.sort((a, b) => rank.indexOf(a.type) - rank.indexOf(b.type)), (x.content = x.content?.filter((n, i, all) => n.type !== 'orderedList' || all[i - 1]?.type !== 'orderedList')), x.content?.forEach(tidy))
    tidy(json)
    editor.commands.setContent(json)
    const text = toMarkdown(editor.state.doc)
    const want = read(shown(editor.getJSON()))
    for (const [name, render] of Object.entries(READERS)) {
      const got = read(render(text))
      if (got !== want) bad.push({ n, name, text, want, got })
    }
    // And the editor itself, which must also write the same file again.
    editor.commands.setContent(toHTML(text))
    const again = toMarkdown(editor.state.doc)
    if (again !== text) bad.push({ n, name: '再存一次', text, want: text, got: again })
  }
  return bad
}
