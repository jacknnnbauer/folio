import { DOMSerializer, Fragment } from '@tiptap/pm/model'
import contentCss from './content.css'
import { english, tr } from './i18n.js'
import { toMarkdown } from './markdown.js'
import printCss from './print.css'
import { THEMES, themeVars } from './themes.js'
import { familiesFor, typeVars } from './type.js'

const WIDTH = { A4: 794, 'A4 landscape': 1123, A5: 559, letter: 816 }
const HEIGHT = { A4: 1123, 'A4 landscape': 794, A5: 794, letter: 1056 }
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The document as an <article>, free of editor-only parts. */
export function article(doc, { toggles, size }) {
  const el = document.createElement('article')
  el.className = 'prose'
  el.style.setProperty('--size', `${size}px`)
  el.append(DOMSerializer.fromSchema(doc.type.schema).serializeFragment(doc.content))
  while (el.lastElementChild?.matches('p:empty')) el.lastElementChild.remove()
  for (const p of el.querySelectorAll('p:empty')) p.append(document.createElement('br'))
  for (const box of el.querySelectorAll('input')) box.disabled = true
  for (const raw of el.querySelectorAll('[data-raw]')) {
    raw.removeAttribute('title')
    if (/^\s*<!--[\s\S]*-->\s*$/.test(raw.textContent)) raw.remove()
  }
  if (toggles !== 'asis') for (const d of el.querySelectorAll('details')) d.open = toggles === 'open'
  return el
}

/** The @font-face rules this page needs, and no others. */
function fontFaces(set, body) {
  const wanted = familiesFor(set, !!body.querySelector('em'))
  const sheets = ['fonts', ...(english() ? ['latin'] : [])].map((id) => document.getElementById(id).textContent)
  return sheets.join('\n').match(/@font-face[^}]*\}/g).filter((face) => wanted.has(face.match(/font-family: "([^"]+)"/)[1])).join('\n')
}

function webpage(body, name, options) {
  const css = [
    options.fonts ? fontFaces(options.set, body) : '',
    `:root { ${themeVars(options.theme === 'auto' ? 'paper' : options.theme)} ${typeVars(options.set)} }`,
    options.theme === 'auto' ? `@media (prefers-color-scheme: dark) { :root { ${themeVars('dark')} } }` : '',
    contentCss,
    'body { margin: 0; background: var(--paper); }',
    '.prose { box-sizing: border-box; max-width: 748px; margin: 0 auto; padding: 72px 34px 120px; font-size: var(--size); }',
    '.prose summary { cursor: pointer; }',
    '@media (max-width: 720px) { .prose { padding-top: 36px; } .prose h1 { font-size: 1.7em; } }',
  ].join('\n')
  return `<!doctype html>
<html lang="${/\p{Script=Han}/u.test(body.textContent) || !body.textContent.trim() ? 'zh-CN' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)}</title>
<style>
${css}
</style>
</head>
<body>
${body.outerHTML}
</body>
</html>
`
}

const cssString = (s) => `"${s.replace(/["\\]/g, '\\$&').replace(/[\n<]/g, ' ')}"`

function pageRules(name, { paper, numbers, header }) {
  const small = 'font: 9pt sans-serif; color: #7a878a;'
  return `@page { size: ${paper}; margin: 20mm 18mm 20mm 11mm;
    ${header ? `@top-center { content: ${cssString(name)}; ${small} }` : ''}
    ${numbers ? `@bottom-center { content: counter(page); ${small} }` : ''} }`
}

/** Wires up the export dialog and returns what opens it and what puts its theme names in the current language. */
export function setupExport({ $, source, write, toast, remembered, pictures, setFor, pdf }) {
  const dialog = $('exporter')
  const scope = document.createElement('style')
  scope.textContent = `@media print { ${printCss} }`
  const page = document.createElement('style')
  document.head.append(scope, page)
  let current
  // The Windows app makes the PDF itself, so there is no print window to explain.
  if (pdf) dialog.querySelector('.exnote[data-for="pdf"]').remove()

  const saved = (() => {
    try {
      return JSON.parse(remembered.getItem('zheye-export')) ?? {}
    } catch {
      return {}
    }
  })()
  const themes = [{ id: 'auto', name: '跟随系统' }, ...THEMES]
  $('extheme').append(...themes.map((t) => new Option(t.name, t.id)))
  const controls = { toggles: $('extoggles'), size: $('exsize'), paper: $('expaper'), numbers: $('exnumbers'), header: $('exheader'), theme: $('extheme'), fonts: $('exfonts'), embed: $('exembed') }
  const defaults = { format: 'pdf', toggles: 'open', size: '17', paper: 'A4', numbers: true, header: false, theme: 'auto', fonts: false, embed: true }
  for (const [key, el] of Object.entries(controls)) {
    const value = saved[key] ?? defaults[key]
    if (el.type === 'checkbox') el.checked = value
    else el.value = value
    if (el.value === '') el.value = defaults[key]
  }
  const radios = [...dialog.querySelectorAll('[name="format"]')]
  ;(radios.find((r) => r.value === saved.format) ?? radios[0]).checked = true

  const options = () => {
    const o = {
      format: radios.find((r) => r.checked).value,
      ...Object.fromEntries(Object.entries(controls).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value])),
    }
    // A web page is dressed in the theme picked for it; paper keeps the fonts on screen.
    return { ...o, set: o.format === 'html' ? setFor(o.theme) : document.documentElement.dataset.set }
  }

  function paint() {
    const o = options()
    for (const el of dialog.querySelectorAll('[data-for]')) el.hidden = !el.dataset.for.split(' ').includes(o.format)
    if (!current.local) $('exembedrow').hidden = true
    $('exext').textContent = `.${o.format}`
    $('exgotext').textContent = tr('导出 {format}', { format: { pdf: 'PDF', html: 'HTML', md: 'Markdown' }[o.format] })
    const sheet = $('expage')
    sheet.dataset.set = o.set
    sheet.dataset.theme = o.format !== 'html' ? 'light' : o.theme === 'auto' ? 'paper' : o.theme
    if (o.format === 'md') {
      sheet.replaceChildren(Object.assign(document.createElement('pre'), { textContent: current.text.slice(0, 6000) }))
      sheet.style.minHeight = '380px'
      return
    }
    const pdf = o.format === 'pdf'
    const width = pdf ? WIDTH[o.paper] : 820
    const body = article(current.doc, o)
    pictures.fill(body)
    body.style.cssText += `; zoom: ${270 / width}; font-size: ${o.size}px; padding: ${pdf ? '76px 68px 76px 76px' : '64px 70px'};`
    sheet.style.minHeight = `${(270 / width) * (pdf ? HEIGHT[o.paper] : 1000)}px`
    sheet.replaceChildren(body)
  }

  async function print(name, o) {
    const body = article(current.doc, o)
    await pictures.fill(body)
    const title = document.title
    page.textContent = pageRules(name, o)
    $('print').replaceChildren(body)
    // The browser offers the page title as the file name.
    document.title = name
    const done = () => {
      document.title = title
      $('print').replaceChildren()
    }
    if (pdf) return pdf().finally(done)
    addEventListener('afterprint', done, { once: true })
    window.print()
  }

  /** The same document with every local picture written into it. */
  async function withPictures(doc) {
    const data = new Map()
    const all = []
    doc.descendants((n) => void (n.type.name === 'image' && all.push(n.attrs.src)))
    for (const src of new Set(all)) data.set(src, await pictures.dataFor(src))
    const copy = (node) =>
      node.type.name === 'image' ? node.type.create({ ...node.attrs, src: data.get(node.attrs.src) }, null, node.marks)
      : node.isText || !node.childCount ? node
      : node.copy(Fragment.from(node.content.content.map(copy)))
    return copy(doc)
  }

  async function go() {
    const o = options()
    const name = $('exname').value.replace(/[\\/:*?"<>|]/g, '').trim() || current.name
    remembered.setItem('zheye-export', JSON.stringify(o))
    if (o.format === 'pdf') {
      if (!pdf) {
        dialog.close()
        return print(name, o)
      }
      const done = await write(`${name}.pdf`, () => print(name, o), 'application/pdf').catch(() => toast(tr('没能生成 PDF。')))
      if (done) dialog.close()
      return
    }
    const make = async () => {
      if (o.format === 'md') return o.embed && current.local ? current.front + toMarkdown(await withPictures(current.doc)) : current.text
      const body = article(current.doc, o)
      await pictures.fill(body, true)
      return webpage(body, name, o)
    }
    const done = await write(`${name}.${o.format}`, make, o.format === 'md' ? 'text/markdown' : 'text/html')
    if (done) dialog.close()
  }

  // Ctrl+P without the dialog prints the document too, not the interface.
  addEventListener('beforeprint', () => {
    if ($('print').childElementCount) return
    current = source()
    const o = options()
    page.textContent = pageRules(current.name, o)
    const body = article(current.doc, o)
    pictures.fill(body)
    $('print').replaceChildren(body)
    addEventListener('afterprint', () => $('print').replaceChildren(), { once: true })
  })

  dialog.onchange = (e) => e.target !== $('exname') && paint()
  dialog.onkeydown = (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key !== 'Enter') return
    e.preventDefault()
    go()
  }
  $('exgo').onclick = go
  $('exclose').onclick = $('excancel').onclick = () => dialog.close()

  const open = () => {
    current = source()
    if (!current.text.trim()) return toast(tr('还没有内容可以导出。'))
    $('exdoc').textContent = current.name
    $('exname').value = current.name
    dialog.showModal()
    paint()
  }
  const words = () => themes.forEach((t, i) => ($('extheme').options[i].text = tr(t.name)))
  return { open, words }
}
