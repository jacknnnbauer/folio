import { Editor } from '@tiptap/core'
import { BubbleMenu } from '@tiptap/extension-bubble-menu'
import { Placeholder } from '@tiptap/extensions'
import { DOMParser as PMParser, Slice } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import * as draft from './draft.js'
import { splitFrontMatter, toHTML, toMarkdown } from './markdown.js'
import { setupExport } from './export.js'
import { collect, english, paintWords, tr } from './i18n.js'
import { createPictures } from './pictures.js'
import { baseExtensions } from './schema.js'
import { plainTables, Structure, TableKeys, tableFromTabs } from './structure.js'
import { THEMES } from './themes.js'
import { isSet, ready, SETS, setOfTheme } from './type.js'
import { insert, Slash } from './slash.js'
import guideZh from './guide.zh.html'
import guideEn from './guide.en.html'
import welcomeZh from './welcome.md'
import welcomeEn from './welcome.en.md'

// Looked up once: the toolbars leave the page while they are hidden.
const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map((el) => [el.id, el]))
const $ = (id) => elements[id]
const raw = $('raw')
collect(document.body)
paintWords()

// The copy shown on the website: a place to try things that leaves the real draft and settings alone.
const demo = location.hash.startsWith('#demo')
// Stored names still say `zheye`, the editor's first name, so nobody's draft or settings go missing.
const remembered = (() => {
  const own = new Map()
  const here = { getItem: (k) => own.get(k) ?? null, setItem: (k, v) => own.set(k, v) }
  try {
    return demo ? here : localStorage
  } catch {
    return here
  }
})()
const welcome = () => (english() ? welcomeEn : welcomeZh)

// `text` is the Markdown as of the last load or conversion; `edited` says the editor has moved on from it.
const file = { name: '', handle: null, saved: '', mtime: 0, eol: '\n', front: '', text: '', edited: false }
let sourceMode = false
let ownsDraft = false // until start() has read the previous draft

/* ---------- editor ---------- */

const parseHTML = (html, schema) => {
  const el = new DOMParser().parseFromString(html, 'text/html').body
  return PMParser.fromSchema(schema).parse(el)
}

const pictures = createPictures({ ask, toast: (t) => toast(t), ownsDraft: () => ownsDraft })

const editor = new Editor({
  element: $('editor'),
  extensions: [
    ...baseExtensions(pictures.extension),
    Slash,
    Structure,
    TableKeys,
    Placeholder.configure({
      showOnlyCurrent: false,
      includeChildren: true,
      placeholder: ({ node, hasAnchor }) => {
        if (node.type.name === 'detailsSummary') return tr('折叠标题')
        if (node.type.name === 'heading') return tr(`${'一二三四五六'[node.attrs.level - 1]}级标题`)
        return hasAnchor && node.type.name === 'paragraph' ? tr('写点什么，或输入 / 插入内容') : ''
      },
    }),
    BubbleMenu.extend({ name: 'marksMenu' }).configure({
      pluginKey: 'marks',
      element: $('tools'),
      options: { placement: 'top', offset: 8 },
      shouldShow: ({ editor: e, state }) =>
        (!state.selection.empty && !!state.doc.textBetween(state.selection.from, state.selection.to).trim() &&
          !e.isActive('codeBlock') && !state.selection.node && (e.view.hasFocus() || $('tools').contains(document.activeElement))),
    }),
    BubbleMenu.extend({ name: 'tableMenu' }).configure({
      pluginKey: 'table',
      element: $('tabletools'),
      options: { placement: 'top-start', offset: 6 },
      getReferencedVirtualElement: () => {
        const { $from } = editor.state.selection
        for (let d = $from.depth; d > 0; d--)
          if ($from.node(d).type.name === 'table') return editor.view.nodeDOM($from.before(d))
        return null
      },
      shouldShow: ({ editor: e, state }) => state.selection.empty && e.isActive('table') && e.view.hasFocus(),
    }),
    BubbleMenu.extend({ name: 'pictureMenu' }).configure({
      pluginKey: 'picture',
      element: $('picturetools'),
      options: { placement: 'top', offset: 8 },
      shouldShow: ({ state }) => state.selection.node?.type.name === 'image',
    }),
  ],
  editorProps: {
    attributes: { 'aria-label': tr('正文'), spellcheck: 'false', class: 'prose' },
    handleClick(view, pos, event) {
      const a = event.target.closest?.('a[href]')
      if (!a || !(event.ctrlKey || event.metaKey)) return false
      window.open(a.href, '_blank', 'noopener')
      return true
    },
    handlePaste(view, event) {
      const files = [...(event.clipboardData?.files ?? [])].filter(pictures.isPicture)
      if (!files.length) return false
      // Word and Excel send a picture of the text along with the text; the text is what was meant.
      const html = event.clipboardData.getData('text/html')
      if (html && new DOMParser().parseFromString(html, 'text/html').body.textContent.trim()) return false
      pictures.insert(view, files)
      return true
    },
    transformPastedHTML(html) {
      if (!/<table/i.test(html)) return html
      const { body } = new DOMParser().parseFromString(html, 'text/html')
      plainTables(body)
      return body.innerHTML
    },
    clipboardTextParser(text, _context, plain, view) {
      const { schema } = view.state
      const doc = plain
        ? schema.node('doc', null, text.split(/\n+/).map((t) => schema.node('paragraph', null, t ? schema.text(t) : null)))
        : parseHTML(tableFromTabs(text.replace(/\r\n?/g, '\n')) ?? toHTML(text.replace(/\r\n?/g, '\n')).replaceAll('<br data-soft="">', '<br>'), schema) // each pasted line stays a line, in every program
      const open = (n) => (n?.type.name === 'paragraph' ? 1 : 0)
      return new Slice(doc.content, open(doc.firstChild), open(doc.lastChild))
    },
    clipboardTextSerializer(slice, view) {
      const { $from, $to } = view.state.selection
      if ($from.sameParent($to)) return slice.content.textBetween(0, slice.content.size, '\n', '\n')
      const doc = view.state.schema.topNodeType.createAndFill(null, slice.content)
      return doc ? toMarkdown(doc).trimEnd() : slice.content.textBetween(0, slice.content.size, '\n\n', '\n')
    },
  },
  onUpdate() {
    file.edited = true
    changed()
  },
  onTransaction: syncMarks,
})

/* ---------- document ---------- */

function currentText() {
  if (sourceMode) return raw.value
  if (file.edited) {
    file.text = file.front + toMarkdown(editor.state.doc)
    file.edited = false
  }
  return file.text
}

function show(text) {
  file.text = text
  file.edited = false
  const [front, body] = splitFrontMatter(text)
  file.front = front
  const doc = parseHTML(toHTML(body), editor.schema)
  // A fresh state, so undo cannot reach back into the previous document.
  editor.view.updateState(EditorState.create({ doc, plugins: editor.state.plugins }))
  if (sourceMode) fillSource(text)
}

function fillSource(text) {
  raw.value = text
  growSource()
}
function growSource() {
  if (CSS.supports('field-sizing', 'content')) return
  raw.style.height = 'auto'
  raw.style.height = `${raw.scrollHeight}px`
}

function load(next) {
  Object.assign(file, { name: '', handle: null, mtime: 0, eol: '\n' }, next)
  file.saved = next.saved ?? next.text
  pictures.open(file.handle, next.pictures)
  show(next.text)
  scrollTo(0, 0)
  refresh()
}

// Converting the whole document takes time in a long one, so it waits for a pause in typing.
let timer
let cost = 0
function changed() {
  clearTimeout(timer)
  timer = setTimeout(refresh, 300 + Math.min(cost * 20, 2000))
}

const isDirty = () => currentText() !== file.saved

function refresh() {
  clearTimeout(timer)
  const began = performance.now()
  const text = currentText()
  const dirty = text !== file.saved
  $('name').textContent = file.name || tr('未命名')
  $('state').textContent = dirty ? tr('未保存') : ''
  document.title = `${dirty ? '● ' : ''}${file.name || tr('未命名')} - ${english() ? '{{en}}' : '{{zh}}'}`
  const plain = sourceMode ? text : editor.state.doc.textBetween(0, editor.state.doc.content.size, ' ', ' ')
  const count = (plain.match(/\p{Script=Han}|[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) ?? [])
    .reduce((n, w) => n + (/\p{Script=Han}/u.test(w) ? (w.match(/\p{Script=Han}/gu).length + (/[A-Za-z0-9]/.test(w) ? 1 : 0)) : 1), 0)
  $('count').textContent = tr('{n} 字', { n: count })
  if (ownsDraft) {
    const { name, handle, saved, mtime, eol } = file
    const data = { text, name, saved, mtime, eol }
    draft.store({ ...data, handle }).catch(() => draft.store(data)).catch(() => (ownsDraft = false))
  }
  cost = performance.now() - began
}

/* ---------- files ---------- */

async function read(blob, handle = null) {
  const bytes = await blob.arrayBuffer()
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('gb18030').decode(bytes)
    toast(tr('这个文件是 GBK 编码，保存时会转成 UTF-8。'))
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  load({ text: text.replace(/\r\n?/g, '\n'), name: blob.name, handle, mtime: blob.lastModified, eol })
}

const TYPES = [{ description: 'Markdown', accept: { 'text/markdown': ['.md', '.markdown'], 'text/plain': ['.txt'] } }]
const cancelled = (e) => e.name === 'AbortError'

async function openFile() {
  if (!(await settle())) return
  if (window.showOpenFilePicker) {
    try {
      const [handle] = await showOpenFilePicker({ types: TYPES })
      return await read(await handle.getFile(), handle)
    } catch (e) {
      if (cancelled(e)) return
    }
  }
  $('picker').click()
}
$('picker').onchange = async (e) => {
  const [f] = e.target.files
  e.target.value = ''
  if (f) await read(f)
}

function suggestedName() {
  if (file.name) return file.name
  return `${titleOf(currentText())}.md`
}
function titleOf(text) {
  const line = splitFrontMatter(text)[1].split('\n').find((l) => /[\p{L}\p{N}]/u.test(l) && !l.startsWith('<details')) ?? ''
  const name = line.replace(/<[^>]+>/g, '').replace(/[\\/:*?"<>|#`~[\]]/g, '').trim().slice(0, 40)
  return name || tr('未命名')
}

function pictureSources(doc) {
  const all = []
  doc.descendants((n) => void (n.type.name === 'image' && all.push(n.attrs.src)))
  return all
}
const currentDoc = () => (sourceMode ? parseHTML(toHTML(splitFrontMatter(raw.value)[1]), editor.schema) : editor.state.doc)

/** Saves new pictures first, so the Markdown never points at something that is not there. */
const placePictures = (handle) => {
  const used = pictureSources(currentDoc())
  return pictures.place(used, handle, (swap) => {
    if (sourceMode) {
      for (const src of used) if (swap(src) !== src) raw.value = raw.value.replaceAll(src, swap(src))
      return
    }
    const { tr } = editor.state
    editor.state.doc.descendants((n, pos) => void (n.type.name === 'image' && swap(n.attrs.src) !== n.attrs.src && tr.setNodeAttribute(pos, 'src', swap(n.attrs.src))))
    editor.view.dispatch(tr)
  })
}

/** Resolves true once the document is safely written. */
async function saveFile() {
  let text, bytes
  const collect = () => {
    text = currentText()
    bytes = file.eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text
  }
  try {
    let { handle } = file
    if (handle) {
      if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') {
        toast(tr('没有写入权限，文件未保存。'))
        return false
      }
      const disk = await handle.getFile().catch(() => null)
      if (disk && file.mtime && disk.lastModified !== file.mtime) {
        const a = await ask(tr('“{name}”在别处被改过。继续保存会覆盖那边的修改。', { name: file.name }), ['取消', '覆盖'])
        if (a !== '覆盖') return false
      }
    } else if (window.showSaveFilePicker) {
      handle = await showSaveFilePicker({ suggestedName: suggestedName(), types: TYPES })
    }
    if (handle) {
      let placed = false
      try {
        placed = await placePictures(handle)
      } finally {
        // Choosing a name already made an empty file; take it back if nothing goes in.
        if (!placed && !file.handle && !(await handle.getFile().catch(() => null))?.size) await handle.remove?.().catch(() => {})
      }
      if (!placed) return false
      pictures.handle = handle
      collect()
      const out = await handle.createWritable()
      await out.write(bytes)
      await out.close()
      Object.assign(file, { handle, name: handle.name, mtime: (await handle.getFile()).lastModified, saved: text })
      refresh()
      toast(tr('已保存'))
      return true
    }
  } catch (e) {
    if (cancelled(e)) return false
    if (file.handle) {
      toast(tr('没能写入“{name}”，内容还在这里。请检查文件是否还在、是否只读。', { name: file.name }))
      return false
    }
  }
  // Browsers without direct file access hand the file over as a download.
  await placePictures(null)
  collect()
  const name = suggestedName()
  download(name, bytes, 'text/markdown')
  Object.assign(file, { name, saved: text })
  refresh()
  toast(tr('已下载“{name}”', { name }))
  return true
}

function download(name, text, type) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name })
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

/** Gives unsaved work a way out before it is replaced. False means stay. */
async function settle() {
  if (!isDirty()) return true
  const a = await ask(tr('“{name}”还没保存。', { name: file.name || tr('未命名') }), ['取消', '不保存', '保存'])
  return a === '不保存' || (a === '保存' && (await saveFile()))
}

async function newFile() {
  if (!(await settle())) return
  load({ text: '' })
  ;(sourceMode ? raw : editor.commands).focus()
}

/* ---------- messages ---------- */

/** Answers are named in Chinese, whatever language they are shown in. */
function ask(question, answers) {
  // A new dialog each time: a reused one can still be delivering the last answer.
  const dialog = Object.assign(document.createElement('dialog'), { id: 'ask' })
  const form = Object.assign(document.createElement('form'), { method: 'dialog' })
  form.append(
    ...answers.map((value, i) => {
      const last = i === answers.length - 1
      return Object.assign(document.createElement('button'), { value, textContent: tr(value), className: last ? 'main' : '', autofocus: last })
    }),
  )
  dialog.append(Object.assign(document.createElement('p'), { textContent: question }), form)
  document.body.append(dialog)
  dialog.showModal()
  return new Promise((ok) =>
    dialog.addEventListener('close', () => {
      dialog.remove()
      ok(dialog.returnValue)
    }),
  )
}

let toastTimer
function toast(text) {
  $('toast').textContent = text
  $('toast').classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), Math.max(1600, text.length * 160))
}

/* ---------- views ---------- */

function toggleSource() {
  const text = currentText()
  sourceMode = !sourceMode
  if (sourceMode) fillSource(text)
  else if (text !== file.text) show(text)
  $('editor').hidden = sourceMode
  raw.hidden = !sourceMode
  showButtons()
  $('source').setAttribute('aria-pressed', String(sourceMode))
  if (sourceMode) {
    growSource()
    raw.focus({ preventScroll: true })
  } else editor.commands.focus(undefined, { scrollIntoView: false })
  refresh()
}

const systemDark = matchMedia('(prefers-color-scheme: dark)')
const chosen = (key, known) => {
  const id = remembered.getItem(key)
  return known(id) ? id : 'auto'
}
const themeChoice = () => chosen('zheye-theme', (id) => THEMES.some((t) => t.id === id))
const setChoice = () => chosen('zheye-set', isSet)
const setFor = (theme) => (setChoice() === 'auto' ? setOfTheme(theme) : setChoice())
async function paintTheme() {
  const theme = themeChoice()
  const set = setFor(theme)
  for (const [box, id] of [[$('colors'), theme], [$('sets'), setChoice()]])
    for (const b of box.children) b.setAttribute('aria-checked', String(b.value === id))
  document.documentElement.dataset.theme = theme !== 'auto' ? theme : systemDark.matches ? 'dark' : 'paper'
  if (document.documentElement.dataset.set === set) return
  await ready(set)
  if (set === setFor(themeChoice())) document.documentElement.dataset.set = set
}
const choice = (value, label) => {
  const b = Object.assign(document.createElement('button'), { type: 'button', value })
  b.setAttribute('role', 'radio')
  b.append(...label)
  return b
}
function fillMenu() {
  $('colors').replaceChildren(
    ...[{ id: 'auto', name: '跟随系统' }, ...THEMES].map(({ id, name, colors }) => {
      const dot = document.createElement('i')
      dot.style.background = colors ? `linear-gradient(135deg, ${colors[0]} 50%, ${colors[5]} 50%)` : 'linear-gradient(135deg, #F7F6F3 50%, #1B1D21 50%)'
      return choice(id, [dot, tr(name)])
    }),
  )
  $('sets').replaceChildren(
    choice('auto', [tr('字体随主题')]),
    ...SETS.map(({ id, name }) => {
      const b = choice(id, [tr(name)])
      b.dataset.set = id
      return b
    }),
  )
  for (const b of $('languages').querySelectorAll('button')) b.setAttribute('aria-checked', String((b.value === 'en') === english()))
}
$('themes').onclick = (e) => {
  const b = e.target.closest('#colors button, #sets button')
  if (!b) return
  remembered.setItem(b.parentElement === $('sets') ? 'zheye-set' : 'zheye-theme', b.value)
  paintTheme()
}
$('themes').addEventListener('beforetoggle', (e) => {
  if (e.newState !== 'open') return
  const at = $('theme').getBoundingClientRect()
  // 330 is a little more than its width, so the left edge stays on a narrow screen.
  Object.assign($('themes').style, { top: `${at.bottom + 6}px`, right: `${Math.max(8, Math.min(innerWidth - at.right, innerWidth - 330))}px` })
})
systemDark.addEventListener('change', paintTheme)

/* ---------- text size ---------- */

const SIZE = { normal: 17, min: 13, max: 30 }
let size = SIZE.normal
/** Changes the size of the writing, keeping the line at height `y` where it is on the screen. */
function setSize(next, y = innerHeight / 3) {
  next = Math.min(SIZE.max, Math.max(SIZE.min, Math.round(next) || SIZE.normal))
  const { view } = editor
  const box = $('sheet').getBoundingClientRect()
  const pos = scrollY > 0 && !sourceMode ? view.posAtCoords({ left: box.left + box.width / 2, top: y })?.pos : undefined
  const before = pos === undefined ? 0 : view.coordsAtPos(pos).top
  const along = (y - raw.getBoundingClientRect().top) / (raw.offsetHeight || 1)
  size = next
  document.documentElement.style.setProperty('--write', `${size}px`)
  $('size').textContent = size
  $('smaller').disabled = size === SIZE.min
  $('larger').disabled = size === SIZE.max
  if (sourceMode) {
    growSource()
    if (scrollY > 0) scrollBy(0, raw.getBoundingClientRect().top + along * raw.offsetHeight - y)
  } else if (pos !== undefined) scrollBy(0, view.coordsAtPos(pos).top - before)
}
function chooseSize(next, y) {
  setSize(next, y)
  remembered.setItem('zheye-size', String(size))
}
$('smaller').onclick = () => chooseSize(size - 1)
$('larger').onclick = () => chooseSize(size + 1)
$('size').onclick = () => chooseSize(SIZE.normal)

// Ctrl and the wheel. A listener that may stop the wheel makes all scrolling wait for it,
// so it is only there while Ctrl is down.
let turned = 0
let waiting = false
function turn(e) {
  if (!e.ctrlKey || document.querySelector('dialog[open]')) return
  e.preventDefault()
  turned += e.deltaMode ? e.deltaY * 40 : e.deltaY
  if (waiting) return
  waiting = true
  requestAnimationFrame(() => {
    waiting = false
    // A notch of a mouse wheel is about 100; a touchpad sends many small steps that add up.
    if (Math.abs(turned) < 50) return
    const steps = Math.sign(turned) * Math.max(1, Math.round(Math.abs(turned) / 120))
    turned = 0
    chooseSize(size - steps, e.clientY)
    toast(tr('字号 {n}', { n: size }))
  })
}
const letGo = () => removeEventListener('wheel', turn)
addEventListener('keydown', (e) => e.key === 'Control' && addEventListener('wheel', turn, { passive: false }))
addEventListener('keyup', (e) => e.key === 'Control' && letGo())
addEventListener('blur', letGo)

/* ---------- the row of editing buttons, and the guide ---------- */

// Off unless asked for: the menu on `/` and the buttons on a selection do the same things.
function showButtons() {
  $('buttons').checked = remembered.getItem('zheye-buttons') === 'on'
  $('editbar').hidden = !$('buttons').checked || sourceMode
  syncMarks({ editor })
}
$('buttons').onchange = () => {
  remembered.setItem('zheye-buttons', $('buttons').checked ? 'on' : 'off')
  showButtons()
}
$('help').onclick = () => {
  $('themes').hidePopover()
  $('guidebody').innerHTML = english() ? guideEn : guideZh
  $('guide').showModal()
  $('guidebody').focus()
  $('guidebody').scrollTop = 0
}
$('guideclose').onclick = () => $('guide').close()

/* ---------- language ---------- */

const latinMarks = () => ($('latin').media = english() ? 'all' : 'not all')
function setLanguage(id) {
  if ((id === 'en') === english()) return
  const untouched = !file.handle && !file.name && currentText() === welcome()
  document.documentElement.lang = id === 'en' ? 'en' : 'zh-CN'
  latinMarks()
  remembered.setItem('zheye-lang', id)
  paintWords()
  exporter.words()
  fillMenu()
  paintTheme()
  // A changed set of node views makes the editor draw its content again, with the new words in it.
  const { nodeViews, attributes } = editor.view.props
  const { redrawn, ...views } = nodeViews
  editor.view.setProps({ nodeViews: redrawn ? views : { ...views, redrawn: () => ({}) }, attributes: { ...attributes, 'aria-label': tr('正文') } })
  // The hints in empty lines are remembered by their plugin; taking it out and back makes it write them anew.
  const { state } = editor
  const hints = state.plugins.filter((p) => !p.key.startsWith('tiptap__placeholder'))
  editor.view.updateState(state.reconfigure({ plugins: hints }).reconfigure({ plugins: state.plugins }))
  if (untouched) load({ text: welcome() })
  refresh()
}
$('languages').onclick = (e) => e.target.value && setLanguage(e.target.value)

/* ---------- toolbars ---------- */

const ACTIVE = { 折叠块: ['details'], 一级标题: ['heading', { level: 1 }], 二级标题: ['heading', { level: 2 }], 三级标题: ['heading', { level: 3 }], 无序列表: ['bulletList'], 有序列表: ['orderedList'], 待办: ['taskList'], 引用: ['blockquote'], 代码块: ['codeBlock'], 表格: ['table'] }
const markButtons = [...$('marks').children]
const barButtons = [...$('editbar').querySelectorAll('button')]
const press = (b, on) => b.getAttribute('aria-pressed') !== String(on) && b.setAttribute('aria-pressed', String(on))
function syncMarks({ editor: e }) {
  for (const b of $('editbar').hidden ? markButtons : [...markButtons, ...barButtons]) {
    const is = b.dataset.mark ? [b.dataset.mark] : ACTIVE[b.dataset.block]
    if (is) press(b, e.isActive(...is))
  }
  if (e.state.selection.empty) linkForm(false)
}
function linkForm(on) {
  $('marks').hidden = on
  $('linkform').hidden = !on
}
for (const id of ['marks', 'editbar', 'tabletools', 'picturetools']) $(id).onmousedown = (e) => e.preventDefault()
$('marks').onclick = $('editbar').onclick = (e) => {
  const button = e.target.closest('button')
  if (!button) return
  const { mark, block } = button.dataset
  if (block) {
    const chain = editor.chain().focus()
    return (ACTIVE[block]?.[0] === 'heading' && editor.isActive(...ACTIVE[block]) ? chain.setParagraph() : insert(block, chain)).run()
  }
  if (mark !== 'link') return editor.chain().focus().toggleMark(mark).run()
  askLink()
}

// Where the cursor goes back to, so that the next letter typed does not replace the linked words.
let cursor = { after: 0, cancelled: null }
function askLink() {
  const { selection, doc } = editor.state
  const { from, to, empty } = selection
  if (editor.isActive('codeBlock') || selection.node) return
  if (empty ? !editor.isActive('link') : !doc.textBetween(from, to).trim()) return toast(tr('先选中文字，再加链接。'))
  cursor = { after: to, cancelled: empty ? to : null }
  if (empty) editor.chain().focus().extendMarkRange('link').run()
  // The toolbar waits a moment before it follows a new selection; the form in it is wanted now.
  editor.view.dispatch(editor.state.tr.setMeta('marks', 'show'))
  linkForm(true)
  $('href').value = editor.getAttributes('link').href ?? ''
  $('href').select()
}
$('linkform').onsubmit = (e) => {
  e.preventDefault()
  let href = $('href').value.trim()
  if (href && !/^([a-z][\w+.-]*:|[#/.])/i.test(href) && /^[^\s/]+\.[a-z]{2,}(\/|$)/i.test(href)) href = `https://${href}`
  const chain = editor.chain().focus().extendMarkRange('link')
  ;(href ? chain.setLink({ href }) : chain.unsetLink()).setTextSelection(cursor.after).unsetMark('link').run()
  linkForm(false)
  editor.view.focus() // at once: the chain's own focus comes a frame later, and a letter typed before that would be lost
}
$('href').onkeydown = (e) => {
  if (e.key !== 'Escape') return
  linkForm(false)
  editor.commands.focus(cursor.cancelled)
  editor.view.focus()
}
$('tabletools').onclick = (e) => {
  const { table, align } = e.target.dataset
  if (table) editor.chain().focus()[table]().run()
  if (align) editor.chain().focus().alignColumn(align).run()
}
$('picturetools').onclick = (e) => {
  const { width } = e.target.dataset
  if (width === undefined) return
  if (width === 'delete') return editor.chain().focus().deleteSelection().run()
  const { from } = editor.state.selection
  editor.chain().focus().updateAttributes('image', { width: width ? +width : null }).setNodeSelection(from).run()
}

/* ---------- export ---------- */

const exporter = setupExport({
  $,
  toast,
  remembered,
  pictures,
  setFor,
  source: () => {
    const text = currentText()
    const doc = currentDoc()
    return { text, doc, front: splitFrontMatter(text)[0], local: pictureSources(doc).some(pictures.isLocal), name: (file.name || titleOf(text)).replace(/\.(md|markdown|txt)$/i, '') }
  },
  // The save window must open right on the click, so the contents are made after it.
  async write(name, make, type) {
    if (window.showSaveFilePicker) {
      try {
        const extension = name.slice(name.lastIndexOf('.'))
        const handle = await showSaveFilePicker({ suggestedName: name, types: [{ accept: { [type]: [extension] } }] })
        const out = await handle.createWritable()
        await out.write(await make())
        await out.close()
        toast(tr('已导出“{name}”', { name: handle.name }))
        return true
      } catch (e) {
        if (cancelled(e)) return false
      }
    }
    download(name, await make(), type)
    toast(tr('已下载“{name}”', { name }))
    return true
  },
})

/* ---------- long pastes into the source box ---------- */

// The browser inserts very long text into a textarea line by line, which can take half a minute.
// Writing it directly is instant but clears the box's undo history, so this step keeps its own.
let bigPaste = null
raw.addEventListener('paste', (e) => {
  const files = [...e.clipboardData.files].filter(pictures.isPicture)
  if (files.length && !e.clipboardData.getData('text/plain')) {
    e.preventDefault()
    return document.execCommand('insertText', false, pictures.add(files).map((src) => `![](${src})`).join('\n\n'))
  }
  const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n')
  if (text.length < 5000) return
  e.preventDefault()
  const before = { value: raw.value, start: raw.selectionStart, end: raw.selectionEnd }
  raw.setRangeText(text, before.start, before.end, 'end')
  bigPaste = { before, after: raw.value }
  raw.dispatchEvent(new Event('input', { bubbles: true }))
})
raw.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z' || raw.value !== bigPaste?.after) return
  e.preventDefault()
  const { value, start, end } = bigPaste.before
  bigPaste = null
  raw.value = value
  raw.setSelectionRange(start, end)
  raw.dispatchEvent(new Event('input', { bubbles: true }))
})

/* ---------- wiring ---------- */

// While words are going in, everything but the words fades out; the mouse brings it back.
addEventListener('input', (e) => (e.target === raw || editor.view.dom.contains(e.target)) && document.body.classList.add('typing'))
addEventListener('pointermove', (e) => (e.movementX || e.movementY) && document.body.classList.remove('typing'), { passive: true })
addEventListener('pointerdown', () => document.body.classList.remove('typing'))
document.querySelector('.bar').addEventListener('focusin', () => document.body.classList.remove('typing'))


$('new').onclick = newFile
$('open').onclick = openFile
$('save').onclick = saveFile
$('export').onclick = exporter.open
$('source').onclick = toggleSource
raw.oninput = () => {
  growSource()
  changed()
}

addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || document.querySelector('dialog[open]')) return
  const action = { s: saveFile, o: openFile, '/': toggleSource, k: !sourceMode && editor.view.hasFocus() && askLink }[e.key.toLowerCase()]
  if (!action) return
  e.preventDefault()
  action()
})

$('sheet').onmousedown = (e) => {
  if (e.target !== $('sheet') || sourceMode) return
  e.preventDefault()
  editor.commands.focus()
}

addEventListener('dragover', (e) => e.dataTransfer?.types.includes('Files') && e.preventDefault())
addEventListener('drop', async (e) => {
  // A picture dragged from one place in the text to another is the editor's own business.
  if (!e.dataTransfer?.files.length || editor.view.dragging) return
  e.preventDefault()
  e.stopPropagation()
  const images = [...e.dataTransfer.files].filter(pictures.isPicture)
  if (images.length && !sourceMode) return pictures.insert(editor.view, images, editor.view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos)
  const [f] = e.dataTransfer.files
  const handle = e.dataTransfer.items[0].getAsFileSystemHandle?.().catch(() => null)
  if (!/\.(md|markdown|txt)$/i.test(f.name)) return toast(tr('只能放图片，或 .md、.txt 文件。'))
  if (await settle()) await read(f, (await handle) ?? null)
}, true)

addEventListener('visibilitychange', () => document.hidden && refresh())
addEventListener('beforeunload', (e) => {
  if (ownsDraft) refresh()
  else if (!demo && isDirty()) e.preventDefault()
})

if (demo)
  addEventListener('message', ({ data }) => {
    if (!THEMES.some((t) => t.id === data?.theme)) return
    document.documentElement.dataset.theme = data.theme
    document.documentElement.dataset.set = setOfTheme(data.theme)
  })

async function start() {
  latinMarks()
  fillMenu()
  paintTheme()
  showButtons()
  exporter.words()
  setSize(Number(remembered.getItem('zheye-size')))
  load({ text: '' })
  if (demo) {
    load({ text: welcome() })
    document.body.dataset.ready = ''
    return
  }
  const mine = await draft.claim()
  let previous
  let restored
  try {
    previous = mine ? await draft.load() : undefined
    restored = mine ? await draft.get('pictures') : undefined
    ownsDraft = mine
  } catch {
    toast(tr('这个浏览器不能自动暂存，关闭前请先保存。'))
  }
  if (!mine) toast(tr('{{zh}}已在另一个窗口打开。这个窗口不会自动暂存，关闭前请先保存。'))
  load(previous ? { ...previous, pictures: restored ?? [] } : { text: mine ? welcome() : '' })
  document.body.dataset.ready = ''
}
start()
