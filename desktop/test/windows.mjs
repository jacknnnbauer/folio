// Uses the finished exe on a real Windows, the way a person would, with files on a real disk.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const EXE = resolve('../out/文匣.exe')
const SHOTS = resolve('shots')
mkdirSync(SHOTS, { recursive: true })
const dir = mkdtempSync(join(tmpdir(), '文 稿 '))
const PORT = 9333
// An elevated program ignores the environment variable for this, so it is set the way an administrator would.
const env = process.env
for (const root of ['HKLM', 'HKCU'])
  execFileSync('reg', ['add', `${root}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments`, '/v', '*', '/t', 'REG_SZ', '/d', `--remote-debugging-port=${PORT} --remote-allow-origins=*`, '/f'])
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms))
const hands = (...args) => execFileSync('python', ['hands.py', ...args], { encoding: 'utf8', timeout: 30000 }).trim()
const shot = (name) => hands('shot', join(SHOTS, `${name}.png`))
const until = async (what, fn, ms = 12000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (await (async () => fn())().catch(() => false)) return
  throw new Error(`没等到：${what}`)
}
const eq = (got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`\n    想要 ${JSON.stringify(want)}\n    得到 ${JSON.stringify(got)}`)
}
const text = (path) => readFileSync(path, 'utf8')
const problems = []
const seen = new WeakSet()
let browser
/** Starts the exe and returns its process and its page. */
async function start(...args) {
  const began = Date.now()
  const before = browser?.isConnected() ? browser.contexts()[0].pages().length : 0
  const app = spawn(EXE, args, { env, stdio: 'ignore' })
  app.gone = new Promise((ok) => app.on('exit', ok))
  if (!before) await until('调试端口', async () => (browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`)), 30000)
  await until('新窗口', () => browser.contexts()[0].pages().length > before)
  const page = browser.contexts()[0].pages().at(-1)
  page.setDefaultTimeout(8000)
  if (!seen.has(page)) {
    seen.add(page)
    page.on('pageerror', (e) => problems.push(e.message))
    page.on('console', (m) => /error|warning/.test(m.type()) && problems.push(m.text()))
  }
  await page.waitForSelector('body[data-ready]')
  await wait(500)
  const ms = await page.evaluate((began) => {
    const page = performance.getEntriesByType('navigation')[0]
    return { 到网页开始: Math.round(performance.timeOrigin - began), 读网页: Math.round(page.responseEnd), 到画出来: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime), 载入完: Math.round(page.loadEventEnd) }
  }, began)
  console.log('  启动', JSON.stringify(ms))
  return { app, page }
}
async function close({ app }, title) {
  hands('close', title)
  await Promise.race([app.gone, wait(8000).then(() => Promise.reject(new Error('窗口没有关上')))])
  await wait(1500)
}
const raw = async (p) => {
  await p.click('#source')
  const t = await p.inputValue('#raw')
  await p.click('#source')
  await wait(150)
  return t
}
const end = async (p) => {
  await p.click('.ProseMirror > p:last-of-type')
  await wait(150)
  await p.keyboard.press('Control+End')
}

let failed = 0
let count = 0
async function test(name, fn) {
  count++
  const began = Date.now()
  try {
    await fn()
    console.log(`✓ ${name} ${Date.now() - began}ms`)
  } catch (e) {
    failed++
    console.log(`✗ ${name}: ${e.stderr || e.message}`)
    try { shot(`失败-${count}`) } catch {}
  }
}

const first = join(dir, '第 一 篇.md')
const second = join(dir, 'second.md')
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAYAAACNbyblAAAAHElEQVQI12P4//8/w38GIAXDIBKE0DHxgljNBAAO9TXL0Y4OHwAAAABJRU5ErkJggg==', 'base64')
mkdirSync(join(dir, 'assets'))
writeFileSync(join(dir, 'assets', '枣.png'), png)
writeFileSync(first, '# 第一篇\r\n\r\n![](assets/枣.png)\r\n\r\n[站](https://example.com/)\r\n\r\n院子里有一棵枣树。\r\n')
writeFileSync(second, '# Second\n\nOne line.\n')
let a, b

await test('双击 .md：打开、标题、旁边的图片', async () => {
  a = await start(first)
  await until('正文', async () => (await a.page.innerText('.ProseMirror')).includes('枣树'))
  await until('图片', () => a.page.evaluate(() => document.querySelector('.picture img')?.naturalWidth === 5))
  await until('标题', () => hands('titles').includes('第 一 篇.md'))
  shot('1-打开')
})
await test('Ctrl+S 写回原文件，换行不变，没有多余的文件', async () => {
  await end(a.page)
  await a.page.keyboard.type('他爷爷种的。')
  await a.page.keyboard.press('Control+s')
  await until('写入', () => text(first).endsWith('院子里有一棵枣树。他爷爷种的。\r\n'))
  eq(readdirSync(dir).sort(), ['assets', 'second.md', '第 一 篇.md'].sort())
})
await test('粘贴的图片存进旁边的 assets，不用选文件夹', async () => {
  await a.page.evaluate((b64) => {
    const d = new DataTransfer()
    d.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'x.png', { type: 'image/png' }))
    document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }))
  }, png.toString('base64'))
  await wait(300)
  await a.page.keyboard.press('Control+s')
  await until('图片文件', () => readdirSync(join(dir, 'assets')).length === 2)
  await until('文稿里的地址', () => text(first).includes('](assets/x-'))
})
await test('自动保存；别处改过就停下', async () => {
  await a.page.click('#theme')
  await a.page.check('#autosave')
  await a.page.keyboard.press('Escape')
  await end(a.page)
  await a.page.keyboard.type('自动。')
  await until('自动写入', () => text(first).includes('自动。'))
  writeFileSync(first, text(first) + '别处加的\r\n')
  await a.page.keyboard.type('冲突')
  await until('提示', async () => (await a.page.innerText('#state')).includes('Ctrl+S'))
  eq(text(first).includes('冲突'), false)
  await a.page.keyboard.press('Control+s')
  await a.page.click('#ask button[value="覆盖"]')
  await until('覆盖', () => text(first).includes('冲突') && !text(first).includes('别处加的'))
})
await test('刚打完字就关窗口：一个字不丢，重开后不用再允许就能自动保存', async () => {
  await a.page.click('#theme')
  await a.page.click('#colors button[value="dark"]')
  await a.page.keyboard.press('Escape')
  await end(a.page)
  await a.page.keyboard.type('最后一句')
  await close(a, '第 一 篇.md')
  eq(text(first).includes('最后一句'), true)
  a = await start()
  await until('上次的文稿', async () => (await a.page.innerText('.ProseMirror')).includes('最后一句'))
  eq(await a.page.evaluate(() => [document.documentElement.dataset.theme, document.querySelector('#autosave').checked, document.querySelector('.picture img')?.naturalWidth]), ['dark', true, 5])
  await end(a.page)
  await a.page.keyboard.type('又一句')
  await until('自动写入', () => text(first).includes('又一句'))
  shot('2-深色')
})
await test('第二个文件开在第二个窗口；没保存就关会问', async () => {
  b = await start(second)
  await until('正文', async () => (await b.page.innerText('.ProseMirror')).includes('One line.'))
  eq((await a.page.innerText('.ProseMirror')).includes('又一句'), true)
  await b.page.evaluate(() => { const c = document.querySelector('#autosave'); if (c.checked) c.click() })
  await end(b.page)
  await b.page.keyboard.type(' Two.')
  hands('close', 'second.md')
  await b.page.waitForSelector('#ask')
  shot('3-两个窗口')
  await b.page.click('#ask button[value="取消"]')
  await wait(300)
  hands('close', 'second.md')
  await b.page.click('#ask button[value="保存"]')
  await Promise.race([b.app.gone, wait(8000).then(() => Promise.reject(new Error('窗口没有关上')))])
  eq(text(second), '# Second\n\nOne line. Two.\n')
})
await test('拖进来的文件知道自己在哪儿', async () => {
  await a.page.evaluate(() => document.body.append(Object.assign(document.createElement('input'), { type: 'file', id: 'probe' })))
  const cdp = await a.page.context().newCDPSession(a.page)
  const { root } = await cdp.send('DOM.getDocument')
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#probe' })
  await cdp.send('DOM.setFileInputFiles', { nodeId, files: [second] })
  eq(await a.page.evaluate(() => desktop.pathOf(new File(['x'], 'x.md'))), null)
  eq((await a.page.evaluate(() => desktop.pathOf(document.querySelector('#probe').files[0])))?.toLowerCase(), second.toLowerCase())
  await a.page.evaluate(() => document.querySelector('#probe').remove())
  const data = { items: [], files: [second], dragOperationsMask: 1 }
  for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: 400, y: 300, data })
  await until('打开', async () => (await a.page.innerText('#name')) === 'second.md')
  await end(a.page)
  await a.page.keyboard.type(' Three.')
  await a.page.keyboard.press('Control+s')
  await until('写入', () => text(second).includes('Three.'))
})
await test('新文稿：Windows 的保存窗口，自动补 .md；取消不出错', async () => {
  await a.page.keyboard.press('Control+s')
  await wait(300)
  await a.page.click('#new')
  await wait(300)
  await a.page.keyboard.type('# 新稿')
  await wait(500)
  await a.page.keyboard.press('Control+s')
  console.log('  ' + hands('dialog', join(SHOTS, '4-保存窗口.png')).replaceAll('\n', ' | '))
  await wait(500)
  await a.page.keyboard.press('Control+s')
  hands('dialog', join(SHOTS, '4-保存窗口.png'), join(dir, '新的'))
  await until('写入', () => existsSync(join(dir, '新的.md')) && text(join(dir, '新的.md')) === '# 新稿\n')
})
await test('Ctrl+O 打开；导出网页', async () => {
  await a.page.keyboard.press('Control+o')
  hands('dialog', join(SHOTS, '5-打开窗口.png'), first)
  await until('打开', async () => (await a.page.innerText('#name')) === '第 一 篇.md')
  await a.page.click('#export')
  await a.page.check('#exporter input[value="html"]')
  await a.page.click('#exporter footer .main')
  hands('dialog', join(SHOTS, '6-导出窗口.png'), join(dir, '导出.html'))
  await until('导出', () => existsSync(join(dir, '导出.html')) && /data:image\/png/.test(text(join(dir, '导出.html'))))
})
await test('链接在浏览器里打开，文匣自己不动', async () => {
  await a.page.click('.ProseMirror a', { modifiers: ['Control'] })
  await wait(4000)
  try { execFileSync('taskkill', ['/f', '/t', '/im', 'msedge.exe'], { stdio: 'ignore' }) } catch { throw new Error('浏览器没有打开') }
  await wait(500)
  eq([browser.contexts()[0].pages().length, a.page.url().includes('tauri.localhost')], [1, true])
})
await test('历史版本在', async () => {
  await wait(300)
  await a.page.click('#theme')
  await a.page.click('#past')
  await a.page.waitForSelector('#pastlist button')
  shot('7-历史')
  await a.page.keyboard.press('Escape')
})
await test('导出 PDF 直接存成文件', async () => {
  await a.page.click('#export')
  await a.page.check('#exporter input[value="pdf"]')
  await a.page.click('#exporter footer .main')
  hands('dialog', join(SHOTS, '8-导出PDF.png'), join(SHOTS, '导出.pdf'))
  await until('导出', () => readFileSync(join(SHOTS, '导出.pdf')).includes('%%EOF'))
  await wait(800)
  shot('9-导出后')
  eq(await a.page.evaluate(() => document.querySelector('#print').childElementCount), 0)
})
await test('没有报错', async () => eq(problems, []))

console.log(`Windows 测试：${count - failed}/${count} 通过`)
spawn('taskkill', ['/f', '/im', '文匣.exe'])
await wait(500)
process.exit(failed ? 1 : 0)
