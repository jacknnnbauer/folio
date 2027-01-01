// The working copy lives in this browser, so closing the page loses nothing.
// The store is still called `zheye`, the editor's first name, so nobody's draft goes missing.
const open = () =>
  new Promise((ok, fail) => {
    const r = indexedDB.open('zheye', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('draft')
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
let db
// In the Windows app a file is known by its path; see desktop/src/bridge.js.
const revive = window.desktop?.revive ?? ((handle) => handle)

const run = async (mode, fn) => {
  db ??= open()
  const store = (await db).transaction('draft', mode).objectStore('draft')
  return new Promise((ok, fail) => {
    const r = fn(store)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  })
}

export const get = (key) => run('readonly', (s) => s.get(key))
export const folders = async () => ((await get('folders').catch(() => null)) ?? []).map(revive)
export const put = (key, value) => run('readwrite', (s) => s.put(value, key))
export const load = () => run('readonly', (s) => s.get('current')).then((d) => d && { ...d, handle: revive(d.handle) })
export const store = (draft) => run('readwrite', (s) => s.put(draft, 'current'))

const tryLock = () =>
  new Promise((ok) => {
    navigator.locks
      .request('zheye-draft', { ifAvailable: true }, (lock) => {
        ok(!!lock)
        return lock ? new Promise(() => {}) : undefined
      })
      .catch(() => ok(true))
  })

/** False when another window already owns the draft. */
export async function claim() {
  if (!navigator.locks) return true
  // On reload the old page may take a moment to let go.
  for (let i = 0; i < 5; i++) {
    if (await tryLock()) return true
    await new Promise((ok) => setTimeout(ok, 100))
  }
  return false
}
