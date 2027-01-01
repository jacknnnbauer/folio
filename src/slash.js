import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import { TextSelection } from '@tiptap/pm/state'
import { tr } from './i18n.js'
import { tableAround } from './structure.js'

// [名称, Markdown 写法, 搜索词, 命令, 什么时候有用]
const ITEMS = [
  ['折叠块', '', 'zhedie zd zhediekuai zdk toggle details fold', (c) => c.insertToggle()],
  ['一级标题', '#', 'yiji biaoti yjbt bt h1 heading 1', (c) => c.setHeading({ level: 1 })],
  ['二级标题', '##', 'erji biaoti ejbt bt h2 heading 2', (c) => c.setHeading({ level: 2 })],
  ['三级标题', '###', 'sanji biaoti sjbt bt h3 heading 3', (c) => c.setHeading({ level: 3 })],
  ['正文', '', 'zhengwen zw text paragraph', (c) => c.setParagraph()],
  ['待办', '[ ]', 'daiban db renwu todo task check', (c) => c.toggleTaskList()],
  ['无序列表', '-', 'wuxu liebiao wxlb lb bulleted list ul', (c) => c.toggleBulletList()],
  ['有序列表', '1.', 'youxu liebiao yxlb lb numbered ordered list ol', (c) => c.toggleOrderedList()],
  ['引用', '>', 'yinyong yy quote', (c) => c.toggleBlockquote()],
  ['代码块', '```', 'daima dm daimakuai dmk code', (c) => c.toggleCodeBlock()],
  ['表格', '', 'biaoge bg table', (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true })],
  ['图片', '', 'tupian tp photo image picture img', (c) => c.pickPicture()],
  ['分割线', '---', 'fengexian fgx divider hr line', (c) => c.setHorizontalRule()],
]

// Inside a table, where nothing but text and pictures can go in.
const IN_TABLE = [
  ['下面加行', '', 'xiamian jiahang xmjh jh add row below insert', (c) => c.addRowAfter().goCell(1, 0)],
  // The top row of a Markdown table is its heading, so nothing goes above it.
  ['上面加行', '', 'shangmian jiahang smjh jh add row above insert', (c) => c.addRowBefore().goCell(-1, 0), (t) => t.row > 0],
  ['右边加列', '', 'youbian jialie ybjl jl add column right insert', (c) => c.addColumnAfter().goCell(0, 1)],
  ['左边加列', '', 'zuobian jialie zbjl jl add column left insert', (c) => c.addColumnBefore().goCell(0, -1)],
  ['删行', '', 'shanhang sh shanchu delete remove row', (c) => c.removeRow(), (t) => t.rows > 1],
  ['删列', '', 'shanlie sl shanchu delete remove column', (c) => c.deleteColumn(), (t) => t.columns > 1],
  ['左对齐', '', 'zuoduiqi zdq align left', (c) => c.alignColumn('left', true)],
  ['居中', '', 'juzhong jz duiqi align center middle', (c) => c.alignColumn('center', true)],
  ['右对齐', '', 'youduiqi ydq align right', (c) => c.alignColumn('right', true)],
  ['删表', '', 'shanbiao sb shanchu delete remove table', (c) => c.deleteTable()],
  ITEMS.find((i) => i[0] === '图片'),
]

// For getting around rather than writing. They only show once something is typed after `/`.
const hasToggle = (state) => {
  let found = false
  state.doc.descendants((n) => (found ||= n.type.name === 'details', !found && !n.isTextblock))
  return found
}
const AROUND = [
  ['全部收起', '', 'quanbu shouqi qbsq sq zhedie collapse close all fold', (c) => c.foldAll(false), hasToggle],
  ['全部展开', '', 'quanbu zhankai qbzk zk expand open all unfold', (c) => c.foldAll(true), hasToggle],
  ['跳到', '', 'tiaodao td tiaozhuan tz jump goto go outline', null, (state) => titles(state).length > 0],
]

/** Runs one of the items above on `chain`, for the row of buttons. */
export const insert = (name, chain) => ITEMS.find((i) => i[0] === name)[3](chain)

const fits = (q) => ([name, , words]) => {
  const all = words.split(' ')
  return name.includes(q) || all.some((w) => w.startsWith(q)) || all.join('').startsWith(q)
}

// Put in front of the query while a place to jump to is being looked up; no ordinary query can hold it.
const JUMP = '\n'

function search(query, state, more) {
  if (query.startsWith(JUMP)) return places(query.slice(1), state)
  const q = query.toLowerCase().replace(/'/g, '')
  const { $from } = state.selection
  const table = tableAround($from)
  // Titles are short and often hold a slash of their own, so there it takes two letters to bring up the menu.
  const title = $from.parent.type.name === 'detailsSummary'
  const main = title ? [] : table ? IN_TABLE.filter((i) => !i[4] || i[4](table)) : ITEMS
  if (!q) return main
  return [...main.filter(fits(q)), ...(title && q.length < 2 ? [] : [...AROUND, ...more].filter(fits(q)).filter((i) => i[4](state)))]
}

/* ---------- jumping to a title ---------- */

/** Every heading and toggle title but the one being written in, in order, with how deep it sits. */
function titles({ doc, selection }) {
  const list = []
  let under = 0
  const walk = (node, start, depth) =>
    node.forEach((child, offset) => {
      const { name } = child.type
      const pos = start + offset
      if (name === 'heading' || name === 'detailsSummary') {
        if (name === 'heading' && !depth) under = child.attrs.level
        const title = child.textContent.trim()
        const level = name === 'heading' ? depth + child.attrs.level - 1 : depth - 1 + under
        if (title && child !== selection.$from.parent) list.push({ title, pos, level, hint: name === 'heading' ? '#'.repeat(child.attrs.level) : '' })
      } else if (!child.isTextblock && !child.isAtom) walk(child, pos + 1, depth + (name === 'details' ? 1 : 0))
    })
  walk(doc, 0, 0)
  return list
}

const squeeze = (s) => s.toLowerCase().replace(/\s+/g, '')
function places(query, state) {
  const all = titles(state)
  const q = squeeze(query)
  if (q) return all.filter((t) => squeeze(t.title).includes(q)).map((t) => ({ ...t, level: 0 }))
  const least = Math.min(...all.map((t) => t.level))
  return all.map((t) => ({ ...t, level: Math.min(t.level - least, 6) }))
}

function jump({ view }, range, { pos }) {
  const { tr } = view.state
  tr.delete(range.from, range.to)
  const at = tr.mapping.map(pos)
  const $at = tr.doc.resolve(at)
  // Opens the toggles around it. Its own stays as it is when it is a toggle itself.
  for (let d = 1; d < $at.depth; d++) if ($at.node(d).type.name === 'details') tr.setNodeAttribute($at.before(d), 'open', true)
  view.dispatch(tr)
  // Separately, because the cursor cannot enter a toggle's body until it is on screen.
  const end = at + 1 + view.state.doc.nodeAt(at).content.size
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)))
  view.focus()
  const { top, bottom } = view.coordsAtPos(end)
  if (top < 80 || bottom > innerHeight * 0.7) scrollBy(0, top - innerHeight / 4)
}

function pick({ editor, range, props: item }) {
  if (item.pos !== undefined) return jump(editor, range, item)
  if (item[5]) {
    editor.view.dispatch(editor.state.tr.delete(range.from, range.to))
    return item[5]()
  }
  if (item[3]) return item[3](editor.chain().focus().deleteRange(range)).run()
  // Keeps the menu open, now listing the titles.
  editor.view.dispatch(editor.state.tr.insertText(`/${tr('跳到')} `, range.from, range.to))
}

/* ---------- the menu itself ---------- */

function menu() {
  let el, props, active
  const paint = () => {
    el.hidden = !props.items.length
    el.classList.toggle('jump', props.query.startsWith(JUMP))
    el.replaceChildren(
      ...props.items.map((item, i) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.setAttribute('role', 'option')
        b.setAttribute('aria-selected', String(i === active))
        const [label, hint] = item.pos === undefined ? [tr(item[0]), item[1]] : [item.title, item.hint]
        b.append(Object.assign(document.createElement('span'), { textContent: label }))
        if (item.level) b.style.paddingLeft = `${10 + item.level * 16}px`
        if (hint) b.append(Object.assign(document.createElement('kbd'), { textContent: hint }))
        b.onmousedown = (e) => e.preventDefault()
        b.onmousemove = () => i !== active && move(i)
        b.onclick = () => props.command(item)
        return b
      }),
    )
    const rect = props.clientRect?.()
    if (!rect || el.hidden) return
    const below = innerHeight - rect.bottom
    const h = el.offsetHeight
    el.style.left = `${Math.max(8, Math.min(rect.left, innerWidth - el.offsetWidth - 8))}px`
    el.style.top = `${below < h + 12 && rect.top > below ? Math.max(8, rect.top - h - 6) : rect.bottom + 6}px`
  }
  const move = (i) => {
    active = i
    ;[...el.children].forEach((b, n) => b.setAttribute('aria-selected', String(n === i)))
  }
  // A lone `/` in a table cell often just means “none”. Nothing is picked out then, so Enter and Tab move on as usual.
  const first = (p) => (!p.query && tableAround(p.editor.state.selection.$from) ? -1 : 0)
  const update = (p) => {
    const same = props?.query === p.query
    props = p
    if (!same) {
      active = first(p)
      el.scrollTop = 0
    }
    paint()
  }
  const place = () => el && paint()
  return {
    onStart(p) {
      el = document.createElement('div')
      el.className = 'float slash'
      el.setAttribute('role', 'listbox')
      el.setAttribute('aria-label', tr('插入'))
      document.body.append(el)
      addEventListener('scroll', place, { passive: true })
      update(p)
    },
    onUpdate: update,
    onKeyDown({ event }) {
      const n = props?.items.length
      if (!el || !n) return false
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        move(event.key === 'ArrowDown' ? (active + 1) % n : active > 0 ? active - 1 : n - 1)
        el.children[active].scrollIntoView({ block: 'nearest' })
        return true
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && active >= 0) {
        props.command(props.items[active])
        return true
      }
      return false
    },
    onExit() {
      removeEventListener('scroll', place)
      el?.remove()
      el = props = undefined
    },
  }
}

// `/` works after anything but a Latin letter, digit or another slash (so not in URLs or 1/2).
// Chinese input methods may type `、` for that key; at the start of a line it counts too.
// After `/跳到` the rest may hold spaces, like the titles it looks for.
const TO = /(?:^、|(?:^|[^A-Za-z0-9/:.<])[/／])((?:(?:跳到|跳转)\s*|(?:tiaodao|td|go to|goto|go|jump to|jump)\s+)([^\0\ufffc]{0,40}))$/i
function match({ $position }) {
  const before = $position.parent.textBetween(0, $position.parentOffset, '\0', '\ufffc')
  const to = $position.pos
  const j = before.match(TO)
  if (j) return { range: { from: to - j[1].length - 1, to }, query: JUMP + j[2], text: j[0].slice(-j[1].length - 1) }
  const m = before.match(/(?:^|[^A-Za-z0-9/:.<])[/／]([^\s/／]{0,16})$/) ?? before.match(/^、([^\s、]{0,16})$/)
  if (!m) return null
  return { range: { from: to - m[1].length - 1, to }, query: m[1], text: m[0].slice(-m[1].length - 1) }
}

export const Slash = Extension.create({
  name: 'slash',
  // [name, '', words, null, when, what to do] for things that happen outside the text.
  addOptions: () => ({ more: [] }),
  // While the menu is open its keys come before those of tables and toggles.
  priority: 300,
  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        char: '/',
        items: ({ query, editor }) => search(query, editor.state, this.options.more),
        findSuggestionMatch: match,
        allow: ({ state, range }) => ['paragraph', 'heading', 'detailsSummary'].includes(state.doc.resolve(range.from).parent.type.name),
        command: pick,
        render: menu,
      }),
    ]
  },
})
