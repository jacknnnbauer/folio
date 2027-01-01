import { Node } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import HardBreak from '@tiptap/extension-hard-break'
import Image from '@tiptap/extension-image'
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import { Plugin, Selection } from '@tiptap/pm/state'
import { tr } from './i18n.js'

// Syntax the editor has no block for (footnotes, formulas, raw HTML…) is kept
// verbatim in one of these two nodes, so opening and saving a file never eats it.
const RawInline = Node.create({
  name: 'rawInline',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({
    text: { default: '', parseHTML: (el) => el.textContent, renderHTML: () => ({}) },
  }),
  parseHTML: () => [{ tag: 'span[data-raw]' }],
  renderHTML: ({ node }) => [
    'span',
    { 'data-raw': '', title: tr('按原样保留，可在源码里修改') },
    node.attrs.text,
  ],
})

const RawBlock = Node.create({
  name: 'rawBlock',
  group: 'block',
  atom: true,
  addAttributes: () => ({
    text: { default: '', parseHTML: (el) => el.textContent, renderHTML: () => ({}) },
  }),
  parseHTML: () => [{ tag: 'pre[data-raw]', priority: 100, preserveWhitespace: 'full' }],
  renderHTML: ({ node }) => [
    'pre',
    { 'data-raw': '', title: tr('按原样保留，可在源码里修改') },
    node.attrs.text,
  ],
})

// `soft` marks a plain newline in the source, as opposed to an explicit `\` break.
const Break = HardBreak.extend({
  addAttributes: () => ({
    soft: {
      default: false,
      parseHTML: (el) => el.hasAttribute('data-soft'),
      renderHTML: (a) => (a.soft ? { 'data-soft': '' } : {}),
    },
  }),
})

const newToggle = (schema, title = null) =>
  schema.nodes.details.create(null, [
    schema.nodes.detailsSummary.create(null, title),
    schema.nodes.detailsContent.create(null, schema.nodes.paragraph.create()),
  ])
const isBlank = (node) => node.type.name === 'paragraph' && node.content.size === 0
export const bodyIsBlank = (details) => details.child(1).childCount === 1 && isBlank(details.child(1).firstChild)
const titleStart = (pos) => pos + 2
const bodyStart = (pos, details) => pos + 1 + details.firstChild.nodeSize + 2
const putCursor = (tr, pos) => tr.setSelection(Selection.near(tr.doc.resolve(pos))).scrollIntoView()

// A toggle with nothing inside turns back into an ordinary line.
function unwrapBlank(state, view) {
  const { $from } = state.selection
  const pos = $from.before(-1)
  const details = $from.node(-1)
  if (!bodyIsBlank(details)) return false
  const line = state.schema.nodes.paragraph.create(null, details.firstChild.content)
  view.dispatch(putCursor(state.tr.replaceWith(pos, pos + details.nodeSize, line), pos + 1))
  return true
}

// Enter on the last blank line of a body finishes the toggle and starts the next one.
const ToggleBody = DetailsContent.extend({
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { state, view } = editor
        const { $from, empty } = state.selection
        const body = $from.depth > 2 && $from.node(-1)
        if (!empty || !body || body.type !== this.type || !isBlank($from.parent)) return false
        if ($from.index(-1) !== body.childCount - 1) return false
        const tr = state.tr
        if (body.childCount > 1) tr.delete($from.before(), $from.after())
        const next = tr.mapping.map($from.after(-2))
        tr.insert(next, newToggle(state.schema))
        view.dispatch(putCursor(tr, titleStart(next)))
        return true
      },
    }
  },
})

// The outermost closed toggle whose body holds this position, if any.
function closedAround($pos) {
  for (let d = 1; d < $pos.depth; d++) {
    const node = $pos.node(d)
    if (node.type.name === 'details' && !node.attrs.open && $pos.index(d) === 1) return { node, pos: $pos.before(d) }
  }
  return null
}

const Toggle = Details.extend({
  addProseMirrorPlugins() {
    return [
      // Keeps the cursor out of hidden text. This replaces the library's own version, which looks at
      // the page as it was before the edit and so throws the cursor to the start of a closed title
      // whenever two or more characters arrive at once (an emoji, a paste).
      new Plugin({
        appendTransaction: (trs, before, state) => {
          if (!state.selection.empty || !trs.some((tr) => tr.selectionSet || tr.docChanged)) return null
          const hidden = closedAround(state.selection.$from)
          if (!hidden) return null
          const { node, pos } = hidden
          const end = pos + node.nodeSize
          const title = pos + node.firstChild.nodeSize
          const fromTitle = before.selection.head > pos && before.selection.head <= title
          const next = Selection.near(state.doc.resolve(end), 1)
          const target = fromTitle && next.from >= end ? next : Selection.near(state.doc.resolve(title), -1)
          return state.tr.setSelection(target)
        },
      }),
      new Plugin({
        props: {
          handleDOMEvents: {
            // Pressing the triangle must not drag the cursor to it.
            mousedown(view, event) {
              if (event.target.closest?.('button')?.parentElement?.dataset.type !== 'details') return false
              event.preventDefault()
              return true
            },
            // Opening an empty toggle puts the cursor where there is something to write.
            click(view, event) {
              const dom = event.target.closest?.('button')?.parentElement
              if (dom?.dataset.type !== 'details') return false
              const $pos = view.state.doc.resolve(view.posAtDOM(dom, 0))
              const details = $pos.parent
              if (details.type.name === 'details' && details.attrs.open && bodyIsBlank(details))
                view.dispatch(putCursor(view.state.tr, bodyStart($pos.before(), details)))
              return false
            },
          },
        },
      }),
    ]
  },
  addCommands() {
    return {
      ...this.parent?.(),
      // Turns the current block into a toggle, its text becoming the title.
      insertToggle:
        () =>
        ({ state, tr, dispatch }) => {
          const { schema } = state
          const { $from } = tr.selection
          const block = $from.parent
          const depth = $from.depth
          if (!block.isTextblock || depth === 0) return false

          const inline = []
          block.forEach((n) => n.isText && inline.push(n))
          const holder = $from.node(depth - 1)
          const index = $from.index(depth - 1)
          const replaces = holder.canReplaceWith(index, index + 1, schema.nodes.details)
          if (!replaces && !holder.canReplaceWith(index + 1, index + 1, schema.nodes.details)) return false
          if (!dispatch) return true

          const at = replaces ? $from.before() : $from.after()
          if (replaces) tr.replaceWith(at, $from.after(), newToggle(schema, inline))
          else tr.insert(at, newToggle(schema))
          const summary = tr.doc.nodeAt(at).firstChild
          tr.setSelection(Selection.near(tr.doc.resolve(at + 2 + summary.content.size), -1))
          tr.scrollIntoView()
          return true
        },
    }
  },
  addKeyboardShortcuts() {
    const parent = this.parent?.() ?? {}
    const inSummary = (state) => state.selection.$from.parent.type.name === 'detailsSummary'
    return {
      ...parent,
      'Mod-Enter': ({ editor }) => {
        const { $from } = editor.state.selection
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name !== 'details') continue
          const pos = $from.before(d)
          const node = $from.node(d)
          const open = !node.attrs.open
          const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, open })
          // Closing from inside would strand the cursor in hidden text.
          if (!open) tr.setSelection(Selection.near(tr.doc.resolve(pos + node.firstChild.nodeSize), -1))
          editor.view.dispatch(tr)
          // A second step, because the cursor cannot enter the body until it is on screen.
          if (open && bodyIsBlank(node)) editor.view.dispatch(putCursor(editor.state.tr, bodyStart(pos, node)))
          return true
        }
        return false
      },
      Enter: (props) => {
        const { state, view } = props.editor
        if (!inSummary(state) || !state.selection.empty) return parent.Enter?.(props) ?? false
        const { schema, tr } = state
        const { $from } = state.selection
        const details = $from.node(-1)
        const title = $from.parent
        const pos = $from.before(-1)
        // Nothing written at all: the run of toggles ends here.
        if (!title.content.size && unwrapBlank(state, view)) return true
        if (details.attrs.open) {
          // The body already starts with a blank line: go there instead of adding another.
          if (!isBlank(details.child(1).firstChild)) return parent.Enter?.(props) ?? false
          view.dispatch(putCursor(tr, bodyStart(pos, details)))
          return true
        }
        if (title.content.size && $from.parentOffset === 0) {
          view.dispatch(tr.insert(pos, newToggle(schema)).scrollIntoView())
          return true
        }
        const rest = title.content.cut($from.parentOffset)
        tr.delete($from.pos, $from.end())
        const next = tr.mapping.map($from.after(-1))
        view.dispatch(putCursor(tr.insert(next, newToggle(schema, rest)), titleStart(next)))
        return true
      },
      Backspace: (props) => {
        const { state } = props.editor
        // Mid-title deletes are left to the browser, which gets emoji right.
        if (inSummary(state) && state.selection.$from.parentOffset !== 0) return false
        if (inSummary(state) && state.selection.empty && unwrapBlank(state, props.editor.view)) return true
        return parent.Backspace?.(props) ?? false
      },
    }
  },
})

// One paragraph per cell: that is all a Markdown table can hold.
const Cell = TableCell.extend({ content: 'paragraph' })
const HeaderCell = TableHeader.extend({ content: 'paragraph' })

export const baseExtensions = (picture = Image.configure({ inline: true, allowBase64: true })) => [
  StarterKit.configure({
    underline: false,
    hardBreak: false,
    link: { openOnClick: false, defaultProtocol: 'https' },
    codeBlock: { enableTabIndentation: true, tabSize: 2 },
    dropcursor: { color: 'var(--accent)', width: 2 },
  }),
  Break,
  picture,
  TaskList,
  TaskItem.configure({
    nested: true,
    a11y: { checkboxLabel: (node) => tr('待办：{text}', { text: node.textContent || tr('空') }) },
  }),
  Toggle.configure({
    persist: true,
    openWithoutDelay: true,
    HTMLAttributes: { class: 'toggle' },
    renderToggleButton: ({ element, isOpen }) => {
      element.setAttribute('aria-label', tr(isOpen ? '收起' : '展开'))
      element.setAttribute('aria-expanded', String(isOpen))
    },
  }),
  DetailsSummary,
  ToggleBody,
  Table,
  TableRow,
  Cell,
  HeaderCell,
  RawInline,
  RawBlock,
]
