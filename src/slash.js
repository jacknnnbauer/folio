import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import { tr } from './i18n.js'

// [名称, Markdown 写法, 搜索词, 命令]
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

/** Runs one of the items above on `chain`, for the row of buttons. */
export const insert = (name, chain) => ITEMS.find((i) => i[0] === name)[3](chain)

export function search(query) {
  const q = query.toLowerCase().replace(/'/g, '')
  if (!q) return ITEMS
  return ITEMS.filter(([name, , words]) => {
    const all = words.split(' ')
    return name.includes(q) || all.some((w) => w.startsWith(q)) || all.join('').startsWith(q)
  })
}

function menu() {
  let el, props, active
  const paint = () => {
    el.hidden = !props.items.length
    el.replaceChildren(
      ...props.items.map((item, i) => {
        const b = document.createElement('button')
        b.type = 'button'
        b.setAttribute('role', 'option')
        b.setAttribute('aria-selected', String(i === active))
        b.append(tr(item[0]))
        if (item[1]) b.append(Object.assign(document.createElement('kbd'), { textContent: item[1] }))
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
  const update = (p) => {
    const same = props?.query === p.query
    props = p
    if (!same) active = 0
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
      active = 0
      addEventListener('scroll', place, { passive: true })
      update(p)
    },
    onUpdate: update,
    onKeyDown({ event }) {
      const n = props?.items.length
      if (!el || !n) return false
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        move((active + (event.key === 'ArrowDown' ? 1 : n - 1)) % n)
        el.children[active].scrollIntoView({ block: 'nearest' })
        return true
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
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
function match({ $position }) {
  const before = $position.parent.textBetween(0, $position.parentOffset, '\0', '\ufffc')
  const m = before.match(/(?:^|[^A-Za-z0-9/:.<])[/／]([^\s/／]{0,16})$/) ?? before.match(/^、([^\s、]{0,16})$/)
  if (!m) return null
  const to = $position.pos
  return { range: { from: to - m[1].length - 1, to }, query: m[1], text: m[0].slice(-m[1].length - 1) }
}

export const Slash = Extension.create({
  name: 'slash',
  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        char: '/',
        items: ({ query }) => search(query),
        findSuggestionMatch: match,
        allow: ({ state, range }) => {
          const { parent } = state.doc.resolve(range.from)
          return parent.type.name === 'heading' || (parent.type.name === 'paragraph' && !/^table/.test(state.doc.resolve(range.from).node(-1)?.type.name))
        },
        command: ({ editor, range, props }) => props[3](editor.chain().focus().deleteRange(range)).run(),
        render: menu,
      }),
    ]
  },
})
