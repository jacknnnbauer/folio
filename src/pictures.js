// Pictures sit in an `assets` folder beside the document and the Markdown points at them.
// Until the document is saved they are kept here (and in the draft); where the browser cannot
// reach a folder, or the writer prefers one file, they are written into the Markdown itself.
import { tr } from './i18n.js'
import Image from '@tiptap/extension-image'
import { NodeSelection, Selection } from '@tiptap/pm/state'
import * as draft from './draft.js'

const ELSEWHERE = /^([a-z][\w+.-]*:|\/|\\|#)/i
const isLocal = (src) => !!src && !ELSEWHERE.test(src)
const keyOf = (src) => {
  let path = src.replace(/[?#].*$/, '')
  try {
    path = decodeURIComponent(path)
  } catch {}
  return path.replace(/\\/g, '/').replace(/^(\.\/)+/, '')
}
const isPicture = (f) => /^image\//.test(f.type)
const EXTENSION = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg', 'image/x-icon': 'ico' }

const readAs = (blob) =>
  new Promise((ok, fail) => {
    const r = new FileReader()
    r.onload = () => ok(r.result)
    r.onerror = () => fail(r.error)
    r.readAsDataURL(blob)
  })

/** A data: address; big photos are first reduced to 2000 pixels across. */
async function embedded(blob) {
  if (blob.size > 600000 && /^image\/(png|jpeg|webp|bmp)$/.test(blob.type)) {
    try {
      const bitmap = await createImageBitmap(blob)
      const scale = Math.min(1, 2000 / bitmap.width)
      const canvas = Object.assign(document.createElement('canvas'), {
        width: Math.round(bitmap.width * scale),
        height: Math.round(bitmap.height * scale),
      })
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const smaller = await new Promise((ok) => canvas.toBlob(ok, 'image/webp', 0.86))
      if (smaller && smaller.size < blob.size) return readAs(smaller)
    } catch {}
  }
  return readAs(blob)
}

export function createPictures({ ask, toast, ownsDraft }) {
  const known = new Map() // path in the Markdown → { blob, url, fresh }
  const views = new Set()
  let folder = null // the folder the document is in
  let locked = null // the same, known from last time but not yet allowed
  let missing = new Set()
  let generation = 0
  const canPick = () => !!window.showDirectoryPicker

  const repaint = () => views.forEach((v) => v.paint())
  const keep = (key, blob, fresh) => known.set(key, { blob, fresh, url: URL.createObjectURL(blob) })
  const remember = () => {
    if (!ownsDraft()) return
    const fresh = [...known].filter(([, p]) => p.fresh).map(([key, p]) => [key, p.blob])
    draft.put('pictures', fresh).catch(() => toast(tr('新图片没能暂存，关闭前请先保存。')))
  }

  async function fetchFrom(dir, key) {
    const parts = key.split('/')
    const name = parts.pop()
    for (const part of parts) dir = await dir.getDirectoryHandle(part)
    return (await dir.getFileHandle(name)).getFile()
  }
  async function find(key) {
    if (known.has(key)) return known.get(key)
    if (!folder || missing.has(key)) return null
    const mine = generation
    try {
      const blob = await fetchFrom(folder, key)
      if (mine !== generation) return null
      if (!known.has(key)) keep(key, blob, false)
      return known.get(key)
    } catch {
      if (mine === generation) missing.add(key)
      return null
    }
  }

  /** The folder inside `dir` that holds the document, or null if it is not in there. */
  async function home(dir, handle) {
    const path = await dir.resolve(handle).catch(() => null)
    if (!path) return null
    for (const part of path.slice(0, -1)) dir = await dir.getDirectoryHandle(part)
    return dir
  }
  async function useFolder(dir) {
    folder = dir
    locked = null
    missing = new Set()
    repaint()
    const all = await draft.folders()
    const rest = []
    for (const d of all) if (!(await d.isSameEntry(dir).catch(() => true))) rest.push(d)
    draft.put('folders', [dir, ...rest].slice(0, 20)).catch(() => {})
  }
  async function chooseFolder(handle, mode) {
    for (;;) {
      const picked = await showDirectoryPicker({ id: 'zheye', mode, ...(handle && { startIn: handle }) })
      const dir = handle ? await home(picked, handle) : picked
      if (dir) return useFolder(dir)
      const a = await ask(tr('“{folder}”里没有“{name}”。请选文稿所在的文件夹。', { folder: picked.name, name: handle.name }), ['取消', '重新选'])
      if (a !== '重新选') throw new DOMException('', 'AbortError')
    }
  }
  const allow = async (dir, mode) => (await dir.requestPermission({ mode })) === 'granted'

  const api = {
    isLocal,
    isPicture,
    handle: null,

    /** A different document is on screen: forget the last one's pictures. */
    async open(handle, restored) {
      const mine = ++generation
      for (const p of known.values()) URL.revokeObjectURL(p.url)
      known.clear()
      missing = new Set()
      folder = locked = null
      api.handle = handle
      for (const [key, blob] of restored ?? []) keep(key, blob, true)
      if (!restored) remember()
      if (!handle) return
      if (handle.parent) {
        folder = handle.parent()
        return repaint()
      }
      for (const dir of await draft.folders()) {
        const at = await dir.resolve(handle).catch(() => null)
        if (!at || mine !== generation) continue
        if ((await dir.queryPermission({ mode: 'read' })) === 'granted') folder = await home(dir, handle)
        else locked = dir
        if (mine === generation) repaint()
        return
      }
    },

    /** Takes in picture files; returns what the Markdown should call them. */
    add(files) {
      const now = new Date()
      const two = (n) => String(n).padStart(2, '0')
      const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
      const paths = files.map((f) => {
        const ext = EXTENSION[f.type] ?? f.type.slice(6).replace(/\W.*/, '')
        const base = (f.name ?? '').replace(/\.\w+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40)
        const stem = `assets/${base && base !== 'image' ? `${base}-` : ''}${stamp}`
        let key = `${stem}.${ext}`
        for (let i = 2; known.has(key); i++) key = `${stem}-${i}.${ext}`
        keep(key, f, true)
        return key
      })
      remember()
      return paths
    },

    /** New pictures this text uses that are not in any file yet. */
    unsaved: (text) => [...known].filter(([key, p]) => p.fresh && (text.includes(key) || text.includes(encodeURI(key)))).map(([key, p]) => [key, p.blob]),
    /** Takes back pictures kept with an earlier version. */
    restore(list) {
      for (const [key, blob] of list) if (!known.has(key)) keep(key, blob, true)
      remember()
      repaint()
    },
    /** Whether new pictures can go into the folder without asking anything. */
    settled: async () => !!folder && (await folder.queryPermission({ mode: 'readwrite' })) === 'granted',

    /** Puts new pictures where the saved document will find them. `embed` swaps addresses for data. */
    async place(used, handle, embed) {
      const fresh = [...new Set(used.filter(isLocal).map(keyOf))].filter((k) => known.get(k)?.fresh)
      if (!fresh.length) return true
      // The Windows app knows the folder from the file's path, so there is nothing to ask.
      if (handle?.parent) folder = handle.parent()
      let inFolder = !!handle && canPick()
      if (inFolder && !folder && !locked) {
        const a = await ask(tr('文稿里有 {n} 张新图片。存到文稿旁边的 assets 文件夹，还是嵌进文稿里？嵌入后只有一个文件，但会大很多。', { n: fresh.length }), ['取消', '嵌进文稿', '存到文件夹'])
        if (!a || a === '取消') return false
        inFolder = a === '存到文件夹'
        if (inFolder) await chooseFolder(handle, 'readwrite')
      }
      if (!inFolder) {
        const data = new Map()
        for (const key of fresh) data.set(key, await embedded(known.get(key).blob))
        embed((src) => (isLocal(src) && data.get(keyOf(src))) || src)
        for (const key of fresh) known.get(key).fresh = false
        remember()
        return true
      }
      if (locked) {
        if (!(await allow(locked, 'readwrite'))) return toast(tr('没有文件夹的写入权限，图片和文稿都没有保存。')), false
        await useFolder(await home(locked, handle))
      } else if (!(await allow(folder, 'readwrite'))) return toast(tr('没有文件夹的写入权限，图片和文稿都没有保存。')), false
      for (const key of fresh) {
        const parts = key.split('/')
        const name = parts.pop()
        let dir = folder
        for (const part of parts) dir = await dir.getDirectoryHandle(part, { create: true })
        const out = await (await dir.getFileHandle(name, { create: true })).createWritable()
        await out.write(known.get(key).blob)
        await out.close()
        known.get(key).fresh = false
      }
      remember()
      return true
    },

    /** Points the images inside an element at something that can be shown, or at the data itself. */
    async fill(el, asData) {
      const images = [...el.querySelectorAll('img')]
      await Promise.all(
        images.map(async (img) => {
          const src = img.getAttribute('src')
          const p = isLocal(src) && (await find(keyOf(src)))
          if (p) img.src = asData ? await embedded(p.blob) : p.url
          if (!asData) await img.decode().catch(() => {})
        }),
      )
    },
    async dataFor(src) {
      const p = isLocal(src) && (await find(keyOf(src)))
      return p ? embedded(p.blob) : src
    },

    async reveal() {
      try {
        if (locked && (await allow(locked, 'read'))) return await useFolder(api.handle ? await home(locked, api.handle) : locked)
        await chooseFolder(api.handle, 'read')
      } catch (e) {
        if (e.name !== 'AbortError') toast(tr('没能打开这个文件夹。'))
      }
    },

    extension: Image.extend({
      addNodeView() {
        return ({ node, view, getPos }) => {
          const dom = Object.assign(document.createElement('span'), { className: 'picture' })
          let shown
          const note = (text, action) => {
            shown = null
            const b = Object.assign(document.createElement(action ? 'button' : 'span'), { className: 'lost', textContent: text })
            if (action) {
              b.type = 'button'
              b.onmousedown = (e) => e.preventDefault()
              b.onclick = action
            }
            dom.replaceChildren(b)
          }
          const self = {
            dom,
            paint() {
              const { src, alt, title, width } = node.attrs
              const label = alt || (/^data:/.test(src) ? '' : keyOf(src ?? '').split('/').pop())
              const show = (url) => {
                const img = shown ?? document.createElement('img')
                img.alt = alt ?? ''
                img.title = title ?? ''
                if (width) img.width = width
                else img.removeAttribute('width')
                if (img.getAttribute('src') !== url) img.src = url
                img.onerror = () => note(tr('图片打不开 {label}', { label }))
                if (!shown) dom.replaceChildren((shown = img))
              }
              if (!isLocal(src)) return show(src ?? '')
              const key = keyOf(src)
              if (known.has(key)) return show(known.get(key).url)
              if (folder && !missing.has(key)) return void find(key).then(() => views.has(self) && self.paint())
              if (folder || !canPick()) return note(tr('找不到图片 {label}', { label }))
              note(tr(locked ? '图片 {label}，点这里允许读取文稿所在的文件夹' : '图片 {label}，点这里选文稿所在的文件夹', { label }), () => api.reveal())
            },
            update(next) {
              if (next.type !== node.type) return false
              node = next
              self.paint()
              return true
            },
            selectNode: () => dom.classList.add('ProseMirror-selectednode'),
            deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
            stopEvent: (e) => !!e.target.closest?.('button'),
            ignoreMutation: () => true,
            destroy: () => views.delete(self),
          }
          dom.onclick = () => shown && view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, getPos())))
          views.add(self)
          self.paint()
          return self
        }
      },
      addCommands() {
        return {
          ...this.parent?.(),
          pickPicture: () => () => {
            const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, id: 'picturepicker', hidden: true })
            document.getElementById('picturepicker')?.remove()
            document.body.append(input)
            input.onchange = () => {
              api.insert(this.editor.view, [...input.files])
              input.remove()
            }
            input.click()
            return true
          },
        }
      },
    }).configure({ inline: true, allowBase64: true }),

    /** Inserts picture files at the cursor, or where they were dropped. */
    insert(view, files, pos) {
      const { schema } = view.state
      const nodes = api.add(files).map((src) => schema.nodes.image.create({ src }))
      let { tr } = view.state
      if (pos != null) tr.setSelection(Selection.near(tr.doc.resolve(pos)))
      const lines = nodes.map((n) => schema.nodes.paragraph.create(null, n))
      const { $from } = tr.selection
      const inText = $from.parent.type === schema.nodes.paragraph
      const inCell = inText && /^table/.test($from.node(-1).type.name)
      if (inText && (inCell || $from.parent.content.size)) {
        tr.replaceWith(tr.selection.from, tr.selection.to, nodes)
        tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(tr.selection.to)), 1))
      } else {
        let at = $from.depth ? $from.after() : tr.selection.to
        let replaced = 0
        if (inText) replaced = $from.parent.nodeSize
        else if ($from.parent.type.name === 'detailsSummary') {
          const details = $from.before(-1)
          tr.setNodeAttribute(details, 'open', true)
          at += 1
          const first = tr.doc.nodeAt(at)
          if (first?.type === schema.nodes.paragraph && !first.content.size) [at, replaced] = [at + first.nodeSize, first.nodeSize]
        }
        tr.replaceWith(at - replaced, at, lines)
        const end = at - replaced + lines.reduce((n, l) => n + l.nodeSize, 0)
        // Somewhere to go on writing.
        if (!tr.doc.resolve(end).nodeAfter?.isTextblock) tr.insert(end, schema.nodes.paragraph.create())
        tr.setSelection(Selection.near(tr.doc.resolve(end + 1)))
      }
      view.dispatch(tr.scrollIntoView())
      view.focus()
    },
  }
  return api
}
