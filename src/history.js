// Earlier versions of what was written, kept in this browser. In a store of its own, apart from the draft.
const DAY = 864e5
const ROOM = 80e6 // characters and picture bytes, all told

const open = () =>
  new Promise((ok, fail) => {
    const r = indexedDB.open('folio-history', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('list', { keyPath: 'id' }) // what there is, without the text
      r.result.createObjectStore('text')
      r.result.createObjectStore('pictures')
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
let db
/** Runs `fn` in one step over all three stores: all of it is kept, or none. */
async function step(mode, fn) {
  db ??= open()
  const t = (await db).transaction(['list', 'text', 'pictures'], mode)
  const done = new Promise((ok, fail) => {
    t.oncomplete = ok
    t.onerror = t.onabort = () => fail(t.error)
  })
  const get = (r) => new Promise((ok, fail) => ((r.onsuccess = () => ok(r.result)), (r.onerror = () => fail(r.error))))
  const result = await fn({ list: t.objectStore('list'), text: t.objectStore('text'), pictures: t.objectStore('pictures') }, get)
  await done
  return result
}

const dayOf = (time) => new Date(time).toDateString()

/** Everything from the last week, then the last version of each day, for as long as there is room. */
export function toDrop(list, now = Date.now()) {
  const days = new Set()
  let size = 0
  return [...list].sort((a, b) => b.id - a.id).filter((v, i) => {
    const day = `${v.doc} ${dayOf(v.id)}`
    const extra = now - v.id > 7 * DAY && days.has(day)
    days.add(day)
    if (!extra) size += v.size
    return extra || (i > 0 && size > ROOM)
  })
}

/** `version` is { doc, name, title, count, text, pictures: [[key, blob]] }. */
export const add = ({ text, pictures, ...about }, now = Date.now()) =>
  step('readwrite', async (s, get) => {
    const list = await get(s.list.getAll())
    const last = list.filter((v) => v.doc === about.doc).at(-1)
    if (last && (await get(s.text.get(last.id))) === text) return
    const id = Math.max(now, (list.at(-1)?.id ?? 0) + 1)
    const entry = { ...about, id, pictures: pictures.map(([k]) => k), size: text.length + pictures.reduce((n, [, b]) => n + b.size, 0) }
    s.list.put(entry)
    s.text.put(text, id)
    for (const [k, blob] of pictures) s.pictures.put(blob, k)
    const drop = toDrop([...list, entry], id)
    if (!drop.length) return
    const gone = new Set(drop.map((v) => v.id))
    const used = new Set([...list, entry].filter((v) => !gone.has(v.id)).flatMap((v) => v.pictures))
    for (const v of drop) {
      s.list.delete(v.id)
      s.text.delete(v.id)
      for (const k of v.pictures) if (!used.has(k)) s.pictures.delete(k)
    }
  })

/** Newest first. */
export const list = () => step('readonly', async (s, get) => (await get(s.list.getAll())).reverse())
export const read = (version) =>
  step('readonly', async (s, get) => {
    const text = await get(s.text.get(version.id))
    const blobs = await Promise.all(version.pictures.map((k) => get(s.pictures.get(k))))
    return { text, pictures: version.pictures.map((k, i) => [k, blobs[i]]).filter(([, b]) => b) }
  })
export const clear = () => step('readwrite', async (s) => Object.values(s).forEach((store) => store.clear()))
