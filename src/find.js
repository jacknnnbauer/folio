// Find and replace. The browser's own search cannot see into closed toggles, and that is where most of a
// long piece is. Toggles around a match are only shown open while it is being looked at; the document itself
// changes when the search ends there.
import { Extension } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { Fragment } from '@tiptap/pm/model'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { tr as say } from './i18n.js'

const key = new PluginKey('find')
const NONE = { matches: [], at: -1, peek: false, marks: DecorationSet.empty }
const AROUND = 400 // how many matches on either side of the current one are coloured in

function search(doc, pattern) {
  const matches = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    // Everything in a line that is not text takes up one place, so places in this string are places in the document.
    const text = node.textBetween(0, node.content.size, '\0', '\ufffc')
    for (const m of text.matchAll(pattern)) matches.push({ from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length })
    return false
  })
  return matches
}

/** The closed toggles a place is hidden in, outermost first. */
function closedAround(doc, pos) {
  const $pos = doc.resolve(pos)
  const list = []
  for (let d = 1; d < $pos.depth; d++) {
    const node = $pos.node(d)
    if (node.type.name === 'details' && !node.attrs.open && $pos.index(d) === 1) list.push({ from: $pos.before(d), to: $pos.after(d) })
  }
  return list
}

export function createFind({ $, toast }) {
  const box = $('find')
  let editor
  let pattern = null // while the box is open and something is written in it
  let origin = 0 // where the cursor was when the search began
  let moved = false // whether the search has gone anywhere yet
  let replaced = false // whether the last thing done here was a replacement, for Ctrl+Z

  const now = () => key.getState(editor.state)
  const current = () => now().matches[now().at]
  const send = (meta, tr = editor.state.tr) => editor.view.dispatch(tr.setMeta(key, meta))

  function colour(doc, { matches, at, peek }) {
    const marks = []
    for (let i = Math.max(0, at - AROUND); i < Math.min(matches.length, at + AROUND); i++)
      marks.push(Decoration.inline(matches[i].from, matches[i].to, { class: i === at ? 'found now' : 'found' }))
    if (peek && matches[at]) for (const { from, to } of closedAround(doc, matches[at].from)) marks.push(Decoration.node(from, to, { class: 'peek' }))
    return DecorationSet.create(doc, marks)
  }

  const plugin = new Plugin({
    key,
    state: {
      init: (_, { doc }) => settle(doc, { matches: pattern ? search(doc, pattern) : [], from: 0, peek: false }),
      apply(tr, old, _, { doc }) {
        const meta = tr.getMeta(key)
        if (!pattern) return NONE
        if (!meta && !tr.docChanged) return old
        const matches = tr.docChanged || meta?.fresh ? search(doc, pattern) : old.matches
        const was = old.matches[old.at]
        return settle(doc, { matches, at: meta?.at, from: meta?.from ?? (was ? tr.mapping.map(was.from) : 0), peek: meta?.peek ?? old.peek })
      },
    },
    props: {
      decorations: (state) => key.getState(state).marks,
      handleDOMEvents: {
        mousedown(view, event) {
          const toggle = event.target.closest?.('.peek')
          if (!toggle) return false
          // A click into a toggle that is only shown open opens it; its triangle does that by itself.
          if (event.target.closest('button')?.parentElement === toggle) send({ peek: false })
          else openFor(current())
          return false
        },
      },
    },
    // Made anew with every document, so a search that is open shows the count for the new one.
    view(view) {
      count(key.getState(view.state))
      return { update: (view, before) => key.getState(before) !== key.getState(view.state) && count(key.getState(view.state)) }
    },
  })
  function settle(doc, { matches, at, from, peek }) {
    if (at === undefined) at = matches.findIndex((m) => m.from >= from)
    if (at < 0 && matches.length) at = 0
    const next = { matches, at, peek }
    return { ...next, marks: colour(doc, next) }
  }

  function openFor(match, tr = editor.state.tr) {
    if (!match) return
    for (const { from } of closedAround(tr.doc, match.from)) tr.setNodeAttribute(from, 'open', true)
    if (tr.docChanged) editor.view.dispatch(tr)
  }

  function count({ matches, at } = now()) {
    $('findcount').textContent = !pattern ? '' : matches.length ? `${at + 1} / ${matches.length}` : say('没有找到')
    for (const id of ['findprev', 'findnext', 'replaceone', 'replaceall']) $(id).disabled = !matches.length
  }

  function look(meta) {
    moved = true
    send({ peek: true, ...meta })
    const match = current()
    if (!match) return
    const { top, bottom } = editor.view.coordsAtPos(match.from)
    if (top < 110 || bottom > innerHeight * 0.8) scrollBy(0, top - innerHeight * 0.35)
  }
  function step(way) {
    const { matches, at } = now()
    if (!matches.length) return
    look({ at: moved ? (at + way + matches.length) % matches.length : at })
  }

  function read() {
    const text = $('findtext').value.replaceAll('\ufffc', '')
    pattern = text ? new RegExp(text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'), 'giu') : null
  }

  function open(replacing = false) {
    const { from, to, empty, $from, $to } = editor.state.selection
    const fresh = box.hidden
    const picked = !empty && $from.sameParent($to) ? editor.state.doc.textBetween(from, to, '\0', '\ufffc') : ''
    const use = editor.view.hasFocus() && picked.trim() && picked.length <= 100
    if (use) $('findtext').value = picked
    if (replacing) showReplace(true)
    box.hidden = false
    if (fresh || use) {
      origin = from
      read()
      // The words just picked out count as found; otherwise nothing moves until something is asked for.
      moved = !!use
      send({ fresh: true, from, peek: false })
    }
    count()
    const field = $(replacing && $('findtext').value ? 'replacement' : 'findtext')
    field.focus()
    field.select()
  }

  /** `stay` leaves the cursor where it is, for when the writer has already gone back to the text. */
  function close(stay = false) {
    if (box.hidden) return
    const match = !stay && moved && current()
    box.hidden = true
    replaced = false
    if (match) openFor(match)
    pattern = null
    send({})
    if (stay) return
    // At the end of the match, not around it, so the next letter typed does not replace it.
    if (match) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, match.to)))
    editor.view.focus()
  }

  const swap = (tr, { from, to }, text) => (text ? tr.insertText(text, from, to) : tr.delete(from, to))
  function replaceOne() {
    const match = current()
    if (!match) return
    // Nothing is replaced before it has been seen.
    if (!moved) return look({})
    const text = $('replacement').value
    send({ from: match.from + text.length, peek: true }, swap(closeHistory(editor.state.tr), match, text))
    replaced = true
    look({})
  }
  function replaceAll() {
    const { matches } = now()
    if (!matches.length) return
    const text = $('replacement').value
    const tr = closeHistory(editor.state.tr)
    // One step for each line of text rather than each match: thousands of steps take seconds.
    const { doc, schema } = editor.state
    const lines = new Map()
    for (const match of matches) {
      const start = doc.resolve(match.from).start()
      lines.set(start, [...(lines.get(start) ?? []), match])
    }
    for (const found of [...lines.values()].reverse()) {
      let content = Fragment.empty
      found.forEach(({ from, to }, i) => {
        if (i) content = content.append(doc.slice(found[i - 1].to, from).content)
        if (text) content = content.append(Fragment.from(schema.text(text, doc.resolve(from).marksAcross(doc.resolve(to)))))
      })
      tr.replaceWith(found[0].from, found.at(-1).to, content)
    }
    send({ peek: false }, tr)
    replaced = true
    toast(say('已替换 {n} 处', { n: matches.length }))
  }

  function showReplace(on) {
    $('replacerow').hidden = !on
    $('replacemore').setAttribute('aria-expanded', String(on))
  }

  $('findtext').oninput = () => {
    replaced = false
    read()
    if (pattern) look({ fresh: true, from: origin })
    else send({})
    count()
  }
  $('replacement').oninput = () => (replaced = false)
  $('findnext').onclick = () => step(1)
  $('findprev').onclick = () => step(-1)
  $('findclose').onclick = () => close()
  $('replaceone').onclick = replaceOne
  $('replaceall').onclick = replaceAll
  $('replacemore').onclick = () => {
    showReplace($('replacerow').hidden)
    $($('replacerow').hidden ? 'findtext' : 'replacement').focus()
  }
  box.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Enter' && e.target.tagName === 'INPUT') {
      e.preventDefault()
      if (e.target === $('findtext')) step(e.shiftKey ? -1 : 1)
      else replaceOne()
    } else if (replaced && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      editor.commands.undo()
    }
  }

  return {
    open,
    close,
    step: (way) => (box.hidden ? open() : step(way)),
    extension: Extension.create({
      name: 'find',
      onBeforeCreate() {
        editor = this.editor
      },
      addKeyboardShortcuts: () => ({ Escape: () => (box.hidden ? false : (close(true), true)) }),
      addProseMirrorPlugins: () => [plugin],
      priority: 250, // below the slash menu, which Escape closes first
    }),
  }
}
