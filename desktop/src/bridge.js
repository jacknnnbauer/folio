// Runs before the page. Stands in for the browser's file access with real paths, under the same names, so the
// editor needs to know very little about where it is. A path, unlike a browser's handle, is never asked about again.
;(() => {
  if (window !== top) return
  const invoke = (command, args, options) =>
    window.__TAURI_INTERNALS__.invoke(command, args, options).catch((e) => {
      throw e?.name ? new DOMException(e.message, e.name) : new Error(String(e))
    })
  const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon' }
  const same = (a, b) => a.toLowerCase() === b.toLowerCase()

  class Entry {
    constructor(path) {
      this.path = path
      this.name = path.split(/[\\/]/).filter(Boolean).pop() ?? ''
    }
    async queryPermission() {
      return 'granted'
    }
    async requestPermission() {
      return 'granted'
    }
    async isSameEntry(other) {
      return same(this.path, other?.path ?? '')
    }
  }
  class FilePath extends Entry {
    kind = 'file'
    async getFile() {
      // The date first: if the file changes in between, it counts as changed.
      const { modified } = await invoke('stat', { path: this.path })
      const data = await invoke('read_file', { path: this.path })
      // Bytes, or a plain list of numbers when the page has to fall back to sending everything as text.
      return new File([Array.isArray(data) ? new Uint8Array(data) : data], this.name, { lastModified: modified, type: TYPES[this.name.split('.').pop().toLowerCase()] ?? '' })
    }
    async createWritable() {
      const parts = []
      return {
        write: async (part) => void parts.push(part),
        close: async () => invoke('write_file', new Uint8Array(await new Blob(parts).arrayBuffer()), { headers: { path: encodeURIComponent(this.path) } }),
      }
    }
    remove() {
      return invoke('remove_file', { path: this.path })
    }
    /** The folder it is in. */
    parent() {
      const end = Math.max(this.path.lastIndexOf('\\'), this.path.lastIndexOf('/'))
      // `C:` alone would mean something else than `C:\`.
      return new FolderPath(this.path.slice(0, /^[a-z]:.$/i.test(this.path.slice(0, end + 1)) ? end + 1 : end))
    }
  }
  class FolderPath extends Entry {
    kind = 'directory'
    at(name) {
      if (!name || /^\.\.?$|[\\/:]/.test(name)) throw new TypeError(name)
      return this.path.replace(/[\\/]$/, '') + (this.path.includes('/') && !this.path.includes('\\') ? '/' : '\\') + name
    }
    async getFileHandle(name, { create = false } = {}) {
      const path = this.at(name)
      if (!create) await invoke('stat', { path })
      return new FilePath(path)
    }
    async getDirectoryHandle(name, { create = false } = {}) {
      const path = this.at(name)
      await invoke(create ? 'make_folder' : 'stat', { path })
      return new FolderPath(path)
    }
    async resolve(entry) {
      const inside = `${this.path.replace(/[\\/]$/, '')}${entry.path.slice(this.path.replace(/[\\/]$/, '').length)[0] ?? ''}`
      if (!/[\\/]$/.test(inside) || !same(entry.path.slice(0, inside.length), inside)) return null
      return entry.path.slice(inside.length).split(/[\\/]/)
    }
  }
  /** What the draft remembers of a handle is only its path and kind. */
  const revive = (kept) => (!kept?.path || kept instanceof Entry ? kept : new (kept.kind === 'directory' ? FolderPath : FilePath)(kept.path))

  const picked = (path, Kind) => {
    if (!path) throw new DOMException('', 'AbortError')
    return new Kind(path)
  }
  const wanted = (types) => ({
    label: types?.[0]?.description || Object.values(types?.[0]?.accept ?? {}).flat().join(' '),
    extensions: Object.values(types?.[0]?.accept ?? {}).flat().map((e) => e.slice(1)),
  })
  window.showOpenFilePicker = async ({ types } = {}) => [picked(await invoke('pick_open', wanted(types)), FilePath)]
  window.showSaveFilePicker = async ({ suggestedName = '', types } = {}) => picked(await invoke('pick_save', { name: suggestedName, ...wanted(types) }), FilePath)
  window.showDirectoryPicker = async () => picked(await invoke('pick_folder'), FolderPath)

  // A dropped file is asked for its path by sending it to the window around the page.
  let asked = 0
  const waiting = new Map()
  const pathOf = (file) =>
    new Promise((ok) => {
      waiting.set(++asked, ok)
      // Refused for a file that is not on the disk, such as one dragged out of a web page.
      window.chrome.webview.postMessageWithAdditionalObjects({ file: asked }, [file])
      setTimeout(ok, 2000, null)
    }).catch(() => null)
  DataTransferItem.prototype.getAsFileSystemHandle = async function () {
    const file = this.getAsFile()
    const path = file && (await pathOf(file))
    return path ? new FilePath(path) : null
  }

  let busy = false
  window.desktop = {
    revive,
    pathOf,
    found(id, path) {
      waiting.get(id)?.(path)
      waiting.delete(id)
    },
    /** The file the window was started with, if there is one. */
    async opened() {
      const path = await invoke('opened')
      return path && new FilePath(path)
    },
    /** What printing would put on paper, as a PDF, with the paper size and margins of the page's own print styles. */
    async pdf() {
      const data = await invoke('print_pdf')
      return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))])
    },
    /** Set by the editor: resolves false to stay open. */
    onclose: null,
    async closing() {
      invoke('closing')
      if (busy) return
      busy = true
      const go = await Promise.resolve(desktop.onclose?.()).catch(() => true)
      busy = false
      if (go !== false) invoke('close_window')
    },
  }

  // The title bar takes the colours of the page.
  let last
  const colour = () => {
    const { backgroundColor, color } = getComputedStyle(document.body)
    const [paper, ink] = [backgroundColor, color].map((c) => c.match(/\d+/g)?.slice(0, 3).map(Number))
    if (paper?.length !== 3 || ink?.length !== 3 || last === backgroundColor + color) return
    last = backgroundColor + color
    invoke('colour_frame', { paper, ink })
  }
  addEventListener('DOMContentLoaded', () => {
    new MutationObserver(colour).observe(document.documentElement, { attributeFilter: ['data-theme'] })
    colour()
  })
  // Keys that mean something in a browser and nothing here.
  addEventListener('keydown', (e) => {
    if (e.key === 'F5' || e.key === 'F7' || ((e.ctrlKey || e.metaKey) && /^[rjugl]$/i.test(e.key))) e.preventDefault()
  })
})()
