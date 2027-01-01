// Keys that rearrange what is already written: nesting, moving, and getting around a table.
import { Extension } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { bodyIsBlank } from './schema.js'

const PAGE = ['doc', 'detailsContent']
const HOLDERS = [...PAGE, 'blockquote', 'bulletList', 'orderedList', 'taskList']

/** Depth of the innermost block around the cursor that sits directly in one of these. */
function blockDepth($pos, holders) {
  for (let d = $pos.depth; d > 0; d--) if (holders.includes($pos.node(d - 1).type.name)) return d
  return 0
}
const inside = ($pos, name) => {
  for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type.name === name) return d
  return 0
}

/** Where the cursor is in the table around it, if there is one. */
export function tableAround($pos) {
  const d = inside($pos, 'table')
  if (!d || $pos.depth < d + 2) return null
  const node = $pos.node(d)
  return { node, start: $pos.start(d), row: $pos.index(d), column: $pos.index(d + 1), rows: node.childCount, columns: node.firstChild.childCount }
}

/** Moves a block to another place and keeps the cursor on the same letter. */
function relocate(view, tr, from, node, to, prepare) {
  const { anchor, head } = view.state.selection
  tr.delete(from, from + node.nodeSize)
  const at = tr.mapping.map(to)
  tr.insert(at, node)
  prepare?.(tr)
  view.dispatch(tr)
  // Separately, because the cursor cannot enter a toggle's body until it is on screen.
  const s = view.state.tr
  view.dispatch(s.setSelection(TextSelection.create(s.doc, at + anchor - from, at + head - from)).scrollIntoView())
  return true
}

function indent({ state, view }) {
  const { $from, $to } = state.selection
  const d = blockDepth($from, PAGE)
  if (!d || $to.depth < d || $to.before(d) !== $from.before(d)) return true
  const holder = $from.node(d - 1)
  const index = $from.index(d - 1)
  const toggle = index > 0 && holder.child(index - 1)
  if (!toggle || toggle.type.name !== 'details') return true
  const from = $from.before(d)
  const pos = from - toggle.nodeSize
  const body = toggle.child(1)
  const tr = state.tr
  let to = from - 2
  if (bodyIsBlank(toggle)) {
    // Its one empty line gives way to what moves in.
    const blank = from - 2 - body.firstChild.nodeSize
    const block = $from.node(d)
    tr.delete(from, from + block.nodeSize).replaceWith(blank, from - 2, block).setNodeAttribute(pos, 'open', true)
    const { anchor, head } = state.selection
    view.dispatch(tr)
    const s = view.state.tr
    view.dispatch(s.setSelection(TextSelection.create(s.doc, blank + anchor - from, blank + head - from)).scrollIntoView())
    return true
  }
  return relocate(view, tr, from, $from.node(d), to, (t) => t.setNodeAttribute(pos, 'open', true))
}

function outdent({ state, view }) {
  const { $from, $to } = state.selection
  const d = blockDepth($from, PAGE)
  if (d < 3 || $from.node(d - 1).type.name !== 'detailsContent') return true
  if ($to.depth < d || $to.before(d) !== $from.before(d)) return true
  const only = $from.node(d - 1).childCount === 1
  const tr = state.tr
  const from = $from.before(d)
  const node = $from.node(d)
  const after = $from.after(d - 2)
  if (!only) return relocate(view, tr, from, node, after)
  const { anchor, head } = state.selection
  tr.insert(after, node).replaceWith(from, from + node.nodeSize, state.schema.nodes.paragraph.create())
  const at = after - node.nodeSize + 2
  tr.setSelection(TextSelection.create(tr.doc, at + anchor - from, at + head - from)).scrollIntoView()
  view.dispatch(tr)
  return true
}

const move = (way) => ({ editor: { state, view } }) => {
  const { $from, $to } = state.selection
  const d = blockDepth($from, HOLDERS)
  if (!d || $to.depth < d || $to.before(d) !== $from.before(d)) return true
  const holder = $from.node(d - 1)
  const index = $from.index(d - 1)
  const other = index + way >= 0 && index + way < holder.childCount && holder.child(index + way)
  if (!other) return true
  const from = $from.before(d)
  return relocate(view, state.tr, from, $from.node(d), way < 0 ? from - other.nodeSize : $from.after(d) + other.nodeSize)
}

/** Enter in a table goes down a row, adding one at the end; on an empty last row it leaves. */
function nextRow({ editor }) {
  const { state, view } = editor
  const { $from, empty } = state.selection
  const d = inside($from, 'table')
  if (!empty || !d) return false
  const table = $from.node(d)
  const row = $from.index(d)
  const column = $from.index(d + 1)
  const start = $from.start(d)
  const last = row === table.childCount - 1
  if (last && row > 0 && !table.child(row).textContent && !table.child(row).firstChild.firstChild.childCount) {
    const tr = state.tr.delete($from.before(d + 1), $from.after(d + 1))
    const after = tr.mapping.map($from.after(d))
    if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, state.schema.nodes.paragraph.create())
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView())
    return true
  }
  if (last) editor.commands.addRowAfter()
  const now = view.state.doc.nodeAt(start - 1)
  const cell = start + TableMap.get(now).positionAt(row + 1, column, now)
  const text = now.child(row + 1).child(column).firstChild
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, cell + 2 + text.content.size)).scrollIntoView())
  return true
}

export const Structure = Extension.create({
  name: 'structure',
  // After lists, tables and code blocks have had their say about Tab.
  priority: 10,
  addStorage: () => ({ leaving: false }),
  addCommands() {
    return {
      goCell: (down, across) => ({ tr }) => {
        const t = tableAround(tr.selection.$from)
        if (!t) return false
        const cell = t.start + TableMap.get(t.node).positionAt(t.row + down, t.column + across, t.node)
        tr.setSelection(TextSelection.create(tr.doc, cell + 2)).scrollIntoView()
        return true
      },
      // Whatever row comes out on top is the heading now, as it will be in the Markdown.
      removeRow: () => ({ tr, commands, state }) => {
        if (!commands.deleteRow()) return false
        const t = tableAround(tr.selection.$from)
        let at = t ? t.start + 1 : 0
        t?.node.firstChild.forEach((cell) => {
          if (cell.type.name !== 'tableHeader') tr.setNodeMarkup(at, state.schema.nodes.tableHeader, cell.attrs)
          at += cell.nodeSize
        })
        return true
      },
      foldAll: (open) => ({ tr }) => {
        tr.doc.descendants((node, pos) => {
          if (node.type.name === 'details' && node.attrs.open !== open) tr.setNodeAttribute(pos, 'open', open)
          return !node.isTextblock
        })
        tr.scrollIntoView()
        return true
      },
      // Asked for twice, an alignment is taken off again, unless `keep`.
      alignColumn: (align, keep) => ({ state, tr, dispatch }) => {
        const { $from } = state.selection
        const d = inside($from, 'table')
        if (!d) return false
        const column = $from.index(d + 1)
        const now = $from.node(d).firstChild.child(column).attrs.align
        const value = now === align && !keep ? null : align
        if (dispatch)
          $from.node(d).forEach((row, offset, r) => {
            let at = $from.start(d) + offset + 1
            row.forEach((cell, _, c) => {
              if (c === column) tr.setNodeAttribute(at, 'align', value)
              at += cell.nodeSize
            })
          })
        return true
      },
    }
  },
  addKeyboardShortcuts() {
    // Tab stays in the text; Escape first lets it move on to the buttons.
    const leave = (fn) => ({ editor }) => {
      if (!this.storage.leaving) return fn(editor)
      this.storage.leaving = false
      return false
    }
    return {
      Tab: leave(indent),
      'Shift-Tab': leave(outdent),
      Escape: () => {
        this.storage.leaving = true
        return false
      },
      'Alt-ArrowUp': move(-1),
      'Alt-ArrowDown': move(1),
    }
  },
  onTransaction() {
    this.storage.leaving = false
  },
})

export const TableKeys = Extension.create({
  name: 'tableKeys',
  priority: 200,
  addKeyboardShortcuts: () => ({ Enter: nextRow }),
})

/** Tables from Excel, Word or a web page, cut down to what Markdown can hold. */
export function plainTables(body) {
  const doc = body.ownerDocument
  for (const table of body.querySelectorAll('table')) {
    const rows = [...table.rows]
    rows.forEach((row, r) => {
      for (const cell of [...row.cells]) {
        const [across, down] = [Math.min(cell.colSpan, 50), Math.min(cell.rowSpan, rows.length - r)]
        const column = cell.cellIndex
        cell.removeAttribute('colspan')
        cell.removeAttribute('rowspan')
        for (let y = 0; y < down; y++)
          for (let x = y ? 0 : 1; x < across; x++) rows[r + y].insertBefore(doc.createElement('td'), rows[r + y].cells[column + x] ?? null)
        for (const block of [...cell.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6')]) {
          if (block.nextSibling && block.textContent.trim()) block.append(doc.createElement('br'))
          block.replaceWith(...block.childNodes)
        }
      }
    })
    const width = Math.max(0, ...rows.map((r) => r.cells.length))
    for (const row of rows) while (row.cells.length < width) row.append(doc.createElement('td'))
    for (const cell of rows[0] ? [...rows[0].cells] : []) {
      const th = doc.createElement('th')
      if (cell.getAttribute('align')) th.setAttribute('align', cell.getAttribute('align'))
      th.append(...cell.childNodes)
      cell.replaceWith(th)
    }
  }
}

/** Rows and tabs, as copied from a spreadsheet → table HTML. */
export function tableFromTabs(text) {
  const rows = text.replace(/\n+$/, '').split('\n').map((l) => l.split('\t'))
  if (rows.length < 2 || rows[0].length < 2 || rows.some((r) => r.length !== rows[0].length)) return null
  const escape = (s) => s.replace(/[&<]/g, (c) => `&#${c.charCodeAt(0)};`)
  return `<table>${rows.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${escape(c)}</td>` : `<th>${escape(c)}</th>`)).join('')}</tr>`).join('')}</table>`
}
