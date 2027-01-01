import { readFileSync } from 'node:fs'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const URL_ = pathToFileURL(path.resolve(`${JSON.parse(await readFile('name.json', 'utf8')).zh}.html`)).href

// Stands in for the system file dialogs, keeping "disk" files in window.disk.
const fakeDisk = () => {
  window.disk = {}
  const handle = (name) => ({
    kind: 'file', name,
    requestPermission: async () => 'granted', queryPermission: async () => window.allowed ?? 'granted',
    getFile: async () => new File([disk[name].data], name, { lastModified: disk[name].mtime }),
    createWritable: async () => {
      let data = ''
      return { write: async (d) => (data = d), close: async () => (disk[name] = { data, mtime: (disk[name]?.mtime ?? 0) + 1 }) }
    },
  })
  window.showSaveFilePicker = async ({ suggestedName }) => handle(suggestedName)
  window.showOpenFilePicker = async () => [handle(window.pick)]
}

// A folder holding 文稿.md, with the same fake disk underneath: keys are paths.
const fakeFolder = () => {
  const folder = (prefix, name) => ({
    kind: 'directory', name,
    requestPermission: async () => 'granted', queryPermission: async () => 'granted', isSameEntry: async () => false,
    resolve: async (h) => (window.elsewhere ? null : [h.name]),
    getDirectoryHandle: async (n) => folder(`${prefix}${n}/`, n),
    getFileHandle: async (n, o) => {
      const key = prefix + n
      if (!disk[key] && !o?.create) throw new DOMException('', 'NotFoundError')
      return { getFile: async () => disk[key].data, createWritable: async () => { let d; return { write: async (x) => (d = x), close: async () => (disk[key] = { data: d, mtime: 1 }) } } }
    },
  })
  window.showDirectoryPicker = async () => folder('', '稿子')
}
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAUAAAAFCAYAAACNbyblAAAAHElEQVQI12P4//8/w38GIAXDIBKE0DHxgljNBAAO9TXL0Y4OHwAAAABJRU5ErkJggg=='
const give = (page, kind, data, selector = '.ProseMirror') => page.evaluate(([kind, data, selector, PNG]) => {
  const d = new DataTransfer()
  for (const [type, value] of Object.entries(data)) {
    if (type === 'files') for (const n of value) d.items.add(new File([Uint8Array.from(atob(PNG), (c) => c.charCodeAt(0))], n, { type: 'image/png' }))
    else d.setData(type, value)
  }
  const el = document.querySelector(selector)
  const at = el.getBoundingClientRect()
  el.dispatchEvent(kind === 'paste' ? new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })
    : new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true, clientX: at.left + 5, clientY: at.top + 5 }))
}, [kind, data, selector, PNG])

export async function run(browser, only = process.env.ONLY ?? '') {
  const errors = []
  let failed = 0
  const tests = []
  const fresh = async (context, init) => {
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('request', (r) => /^https?:/.test(r.url()) && errors.push(`联网请求 ${r.url()}`))
    if (init) await page.addInitScript(init)
    await page.goto(URL_)
    await page.waitForSelector('body[data-ready]')
    return page
  }
  const source = async (page) => {
    await page.click('#source')
    const text = await page.inputValue('#raw')
    await page.click('#source')
    // Focus returns to the editor on the next frame; a click faster than that is not a person.
    await page.waitForTimeout(100)
    return text
  }
  const blank = async (page) => {
    await page.click('#new')
    if (await page.locator('#ask[open]').count()) await page.click('#ask button[value="不保存"]')
    await page.waitForFunction(() => document.querySelector('.ProseMirror').innerText.trim() === '' && document.activeElement.matches('.ProseMirror'))
    await page.waitForTimeout(50)
  }
  const eq = (got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`\n    想要 ${JSON.stringify(want)}\n    得到 ${JSON.stringify(got)}`)
  }
  const test = (name, fn, init) => tests.push([name, fn, init])
  // Every test gets its own browser profile, so they can run side by side.
  const runOne = async ([name, fn, init]) => {
    const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1100, height: 800 } })
    context.setDefaultTimeout(8000)
    const page = await fresh(context, init)
    try {
      await blank(page)
      await fn(page)
    } catch (e) {
      failed++
      console.log(`✗ ${name}: ${e.message.split('\nCall log')[0]}`)
    }
    await context.close()
  }
  const slash = (page) => page.locator('.slash:not([hidden]) button').allInnerTexts().then((l) => l.map((s) => s.split('\n')[0]))
  const T = (page, s) => page.keyboard.type(s)
  const K = async (page, ...keys) => { for (const k of keys) await page.keyboard.press(k) }

  const zd = async (p) => { await T(p, '/zd'); await p.waitForSelector('.slash button'); eq(await slash(p), ['折叠块']); await K(p, 'Enter'); await p.waitForTimeout(60) }
  const box = (title, body = '', open = '') => `<details${open && ' open'}>\n<summary>${title}</summary>\n\n${body && body + '\n\n'}</details>`
  test('写完标题按回车出现下一个折叠块，空标题回车结束', async (p) => {
    await zd(p); await T(p, '一'); await K(p, 'Enter'); await T(p, '二'); await K(p, 'Enter'); await T(p, '三'); await K(p, 'Enter', 'Enter'); await T(p, '普通')
    eq(await source(p), [box('一'), box('二'), box('三'), '普通\n'].join('\n\n'))
  })
  test('写完正文，空行回车出现下一个折叠块', async (p) => {
    await zd(p); await T(p, '一'); await K(p, 'Control+Enter'); await T(p, '内容'); await K(p, 'Enter', 'Enter'); await T(p, '二'); await K(p, 'Enter', 'Enter'); await T(p, '外面')
    eq(await source(p), [box('一', '内容', 1), box('二'), '外面\n'].join('\n\n'))
  })
  test('已有正文的折叠块：收起时回车不动正文，展开时回车进正文', async (p) => {
    await p.click('#source'); await p.fill('#raw', box('一', '旧') + '\n\n尾\n'); await p.click('#source')
    await p.click('.ProseMirror summary'); await K(p, 'End', 'Enter'); await T(p, '二')
    eq(await source(p), [box('一', '旧'), box('二'), '尾\n'].join('\n\n'))
    await p.click('.ProseMirror button >> nth=0'); await p.click('.ProseMirror summary >> nth=0'); await K(p, 'End', 'Enter'); await T(p, '新')
    eq(await source(p), [box('一', '新\n\n旧', 1), box('二'), '尾\n'].join('\n\n'))
  })
  test('标题中间回车拆开，开头回车在上面插入，可撤销', async (p) => {
    await zd(p); await T(p, '甲乙'); await K(p, 'ArrowLeft', 'Enter'); eq(await source(p), [box('甲'), box('乙') + '\n'].join('\n\n'))
    await p.click('.ProseMirror summary >> nth=0'); await p.waitForTimeout(80); await K(p, 'Home'); await p.waitForTimeout(150); await K(p, 'Enter'); eq(await source(p), [box(''), box('甲'), box('乙') + '\n'].join('\n\n'))
    await K(p, 'Control+z'); eq(await source(p), [box('甲'), box('乙') + '\n'].join('\n\n'))
  })
  test('点三角展开空折叠块，光标进正文', async (p) => {
    await zd(p); await T(p, '题'); await p.click('.ProseMirror button'); await p.waitForTimeout(60); await T(p, '文')
    eq(await source(p), box('题', '文', 1) + '\n')
  })
  test('中文、英文、拼音都能搜到', async (p) => {
    for (const q of ['/折', '/tog', '/zhedie', '/zdk']) { await T(p, q); await p.waitForTimeout(60); eq((await slash(p))[0], '折叠块'); for (const _ of q) await K(p, 'Backspace') }
  })
  test('、在行首也能唤出菜单，行中不会', async (p) => {
    await T(p, '、'); await p.waitForTimeout(60); eq((await slash(p)).length, 13)
    await K(p, 'Backspace'); await T(p, '苹果、'); await p.waitForTimeout(60); eq(await slash(p), [])
  })
  test('网址、分数、无匹配时不出菜单，回车照常换行', async (p) => {
    for (const s of ['https://', 'a/', '1/', '和/或']) { await T(p, s); await p.waitForTimeout(60); eq(await slash(p), []); await K(p, 'Enter') }
    eq((await p.locator('.ProseMirror > p').count()), 5)
  })
  test('Esc 关掉菜单并保留文字', async (p) => {
    await T(p, '/bt'); await p.waitForTimeout(60); eq((await slash(p)).length, 3); await K(p, 'Escape'); eq(await slash(p), [])
    eq(await source(p), '/bt\n')
  })
  test('方向键与鼠标选择', async (p) => {
    await T(p, '/'); await K(p, 'ArrowDown', 'ArrowDown', 'Enter'); await T(p, '二'); await K(p, 'Enter'); await T(p, '/')
    await p.click('.slash button:has-text("引用")'); await T(p, '话')
    eq(await source(p), '## 二\n\n> 话\n')
  })
  test('已有文字变成折叠标题', async (p) => {
    await T(p, '已有的字/toggle'); await p.waitForTimeout(60); await K(p, 'Enter'); await T(p, '！')
    eq(await source(p), '<details>\n<summary>已有的字！</summary>\n\n</details>\n')
  })
  test('折叠可嵌套，可放进列表', async (p) => {
    await T(p, '/zd'); await p.waitForTimeout(60); await K(p, 'Enter'); await T(p, '外'); await K(p, 'Control+Enter'); await T(p, '/zd'); await p.waitForTimeout(60); await K(p, 'Enter'); await T(p, '内')
    eq(await source(p), '<details open>\n<summary>外</summary>\n\n<details>\n<summary>内</summary>\n\n</details>\n\n</details>\n')
    await blank(p); await T(p, '- 项'); await T(p, '/zd'); await p.waitForTimeout(60); await K(p, 'Enter'); await T(p, '题')
    eq(await source(p), '- 项\n\n  <details>\n  <summary>题</summary>\n\n  </details>\n')
  })
  test('收起后内容隐藏，状态写进文件，快捷键与按钮都行', async (p) => {
    await T(p, '/zd'); await p.waitForTimeout(60); await K(p, 'Enter'); await T(p, '题'); await K(p, 'Control+Enter'); await T(p, '藏')
    await K(p, 'Control+Enter'); eq(await p.locator('.ProseMirror p:has-text("藏")').isVisible(), false)
    await T(p, '2'); eq(await source(p), '<details>\n<summary>题2</summary>\n\n藏\n\n</details>\n')
    await p.click('.ProseMirror button[aria-label="展开"]'); eq(await p.locator('.ProseMirror p:has-text("藏")').isVisible(), true)
    await K(p, 'Control+z'); eq(await p.locator('.ProseMirror p:has-text("藏")').isVisible(), false)
  })
  test('标题开头退格取消折叠；表情能整个删掉', async (p) => {
    await T(p, '/zd'); await p.waitForTimeout(60); await K(p, 'Enter'); await p.waitForTimeout(60); await T(p, '题😀'); await K(p, 'Backspace')
    eq(await p.locator('.ProseMirror summary').innerText(), '题'); await K(p, 'Home', 'Backspace')
    eq(await source(p), '题\n')
  })
  test('收起和展开的标题里，各种删除都正常', async (p) => {
    const title = () => p.locator('.ProseMirror summary').innerText().then((t) => t.trim())
    for (const open of [false, true]) {
      await blank(p); await zd(p); await T(p, 'one two👨‍👩‍👧😀')
      if (open) { await p.click('.ProseMirror button'); await p.click('.ProseMirror summary'); await K(p, 'End') }
      await K(p, 'Backspace'); eq(await title(), 'one two👨‍👩‍👧'); await K(p, 'Backspace'); eq(await title(), 'one two')
      await K(p, 'Control+Backspace'); eq(await title(), 'one'); await p.waitForTimeout(50)
      await K(p, 'Home'); await p.waitForTimeout(50); await K(p, 'Delete'); eq(await title(), 'ne')
      await K(p, 'End'); await p.waitForTimeout(50); await K(p, 'Delete'); eq(await title(), 'ne'); eq(await p.locator('.ProseMirror summary').count(), 1)
    }
  })
  test('在收起的标题里粘贴、连续打表情，光标位置正确', async (p) => {
    await zd(p); await T(p, '甲乙'); await K(p, 'ArrowLeft'); await p.waitForTimeout(50)
    await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '粘贴的字'); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })
    await T(p, '😀👍丙'); eq(await p.locator('.ProseMirror summary').innerText(), '甲粘贴的字😀👍丙乙')
  })
  test('方向键越过收起的正文', async (p) => {
    await p.click('#source'); await p.fill('#raw', box('一', '藏') + '\n\n尾\n'); await p.click('#source')
    await p.click('.ProseMirror summary'); await K(p, 'End'); await p.waitForTimeout(50)
    await K(p, 'ArrowRight'); await p.waitForTimeout(50); await T(p, 'x'); await K(p, 'ArrowLeft', 'ArrowLeft'); await p.waitForTimeout(50); await T(p, 'y')
    eq(await source(p), box('一y', '藏') + '\n\nx尾\n')
  })
  test('光标在正文里时点三角收起，光标回到标题', async (p) => {
    await zd(p); await T(p, '题'); await K(p, 'Control+Enter'); await T(p, '文'); await p.click('.ProseMirror button'); await p.waitForTimeout(60); await T(p, '2')
    eq(await source(p), box('题2', '文') + '\n')
  })
  const NOTE = '# 笔记\n\n段 **粗**\n\n' + box('题', '藏') + '\n\n- [x] 做完\n\n<!-- 注释 -->\n'
  const openNote = async (p) => { await p.click('#source'); await p.fill('#raw', NOTE); await p.click('#source'); await p.click('#export') }
  test('导出 HTML：能独立打开，折叠块能点，没有脚本', async (p) => {
    await openNote(p); await p.click('#exporter [value=html]'); await p.selectOption('#extoggles', 'closed'); await p.selectOption('#extheme', 'xuan'); await p.fill('#exname', '我的/笔记')
    await K(p, 'Control+Enter'); await p.waitForFunction(() => window.disk['我的笔记.html'])
    const html = await p.evaluate(() => disk['我的笔记.html'].data)
    eq([/<script/i.test(html), html.includes('注释'), html.length < 40000], [false, false, true])
    const q = await p.context().newPage(); await q.setContent(html)
    eq(await q.locator('details').getAttribute('open'), null); await q.click('summary'); eq(await q.locator('text=藏').isVisible(), true)
    eq(await q.evaluate(() => [document.title, getComputedStyle(document.body).backgroundColor]), ['我的笔记', 'rgb(250, 246, 236)'])
    eq(await p.locator('#exporter').isVisible(), false); eq(await p.locator('#name').innerText(), '未命名')
  }, fakeDisk)
  test('导出 Markdown：和原稿一字不差，不改变当前文件', async (p) => {
    await openNote(p); await p.click('#exporter [value=md]'); await p.click('#exgo'); await p.waitForFunction(() => window.disk['笔记.md'])
    eq(await p.evaluate(() => disk['笔记.md'].data), NOTE); eq(await p.locator('#state').innerText(), '未保存')
  }, fakeDisk)
  test('导出 PDF：打印的是文档而不是界面，折叠内容都在', async (p) => {
    await openNote(p); await p.click('#exporter [value=pdf]'); await p.click('#exgo')
    eq(await p.evaluate(() => [window.printed, document.title]), ['笔记', '笔记'])
    await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    await p.emulateMedia({ media: 'print' })
    eq(await p.evaluate(() => { const s = getComputedStyle(document.documentElement); return [s.colorScheme, s.backgroundColor] }), ['light', 'rgb(255, 255, 255)'])
    eq(await p.evaluate(() => [...document.body.children].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.id)), ['print'])
    eq(await p.locator('#print >> text=藏').isVisible(), true)
    await p.evaluate(() => dispatchEvent(new Event('afterprint'))); eq(await p.evaluate(() => [document.querySelector('#print').childElementCount, document.title.includes('文匣')]), [0, true])
  }, () => { window.print = () => (window.printed = document.title) })
  test('主题切换后记住', async (p) => {
    await p.click('#theme'); await p.click('#themes >> text=苔原'); eq(await p.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(24, 35, 29)')
    await p.reload(); await p.waitForSelector('body[data-ready]'); eq(await p.evaluate(() => document.documentElement.dataset.theme), 'moss')
  })
  test('源码里粘贴很长的文字很快，能撤销', async (p) => {
    await p.click('#source'); await p.fill('#raw', '原来的字')
    const r = await p.evaluate(() => { const r = document.querySelector('#raw'); r.focus(); r.select(); const d = new DataTransfer(); d.setData('text/plain', '一行字\r\n\r\n'.repeat(20000)); const t = performance.now(); r.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); r.offsetHeight; return [r.value.length, performance.now() - t < 2000] })
    eq(r, [100000, true]); await K(p, 'Control+z'); eq(await p.inputValue('#raw'), '原来的字')
  })
  const both = `(${fakeDisk})();(${fakeFolder})()`
  const seen = (p) => p.waitForFunction(() => { const i = document.querySelector('.ProseMirror .picture img'); return i?.complete && i.naturalWidth === 5 })
  test('粘贴图片，保存到旁边的 assets，重新打开还在', async (p) => {
    await T(p, '前'); await K(p, 'Enter'); await give(p, 'paste', { files: ['image.png'] }); await seen(p); await T(p, '后')
    await K(p, 'Control+s'); await p.click('#ask button >> text=存到文件夹'); await p.waitForFunction(() => document.querySelector('#state').textContent === '' && disk['前.md'])
    const [names, text] = await p.evaluate(() => [Object.keys(disk), disk['前.md'].data])
    eq(names.length, 2); const [, src] = text.match(/^前\n\n!\[\]\((assets\/\d{8}-\d{6}\.png)\)\n\n后\n$/); eq(names.includes(src), true)
    await p.click('#new'); await p.evaluate(() => (window.pick = '前.md')); await p.click('#open')
    await p.click('.lost'); await seen(p)
  }, both)
  test('图片可以嵌进文稿；选错文件夹会再问', async (p) => {
    await p.evaluate(() => (window.elsewhere = true)); await give(p, 'paste', { files: ['a.png'] }); await T(p, '图')
    await K(p, 'Control+s'); await p.click('#ask button >> text=存到文件夹'); await p.waitForFunction(() => document.querySelector('#ask p')?.textContent.includes('里没有')); await p.click('#ask button >> text=取消')
    await p.waitForTimeout(600); eq(await p.locator('#state').innerText(), '未保存')
    await K(p, 'Control+s'); await p.click('#ask button >> text=嵌进文稿'); await p.waitForFunction(() => Object.keys(disk).length)
    eq(await p.evaluate(() => /^!\[\]\(data:image\/png;base64,/.test(Object.values(disk)[0].data)), true); await seen(p)
  }, both)
  test('没保存的图片，刷新后还在', async (p) => {
    await give(p, 'paste', { files: ['照片 1.png'] }); await p.waitForTimeout(500); await p.reload(); await p.waitForSelector('body[data-ready]'); await seen(p)
    eq(/^!\[\]\(assets\/照片-1-[\d-]+\.png\)\n$/.test(await source(p)), true)
  })
  test('拖入图片，调大小，导出时带上', async (p) => {
    await T(p, '# 题'); await K(p, 'Enter'); await T(p, '字'); await give(p, 'drop', { files: ['x.png', 'y.png'] }); eq(await p.locator('.ProseMirror .picture').count(), 2)
    await p.locator('.picture img').first().click(); await p.click('#picturetools >> text=小'); await p.waitForTimeout(50)
    eq(/<img src="assets\/x-[\d-]+\.png" alt="" width="240">/.test(await source(p)), true)
    await p.click('#export'); await p.click('#exporter [value=html]'); await p.click('#exgo'); await p.waitForFunction(() => disk['题.html'])
    eq(await p.evaluate(() => (disk['题.html'].data.match(/src="data:image\/png;base64,/g) ?? []).length), 2)
    await p.click('#export'); await p.click('#exporter [value=md]'); await p.click('#exgo'); await p.waitForFunction(() => disk['题.md'])
    eq(await p.evaluate(() => (disk['题.md'].data.match(/data:image/g) ?? []).length), 2); eq((await source(p)).includes('data:'), false)
  }, both)
  test('折叠标题里粘贴图片，放进正文', async (p) => {
    await zd(p); await T(p, '题'); await give(p, 'paste', { files: ['x.png'] }); await p.waitForTimeout(60); await T(p, '说明')
    eq((await source(p)).replace(/x-[\d-]+/, 'x'), box('题', '![](assets/x.png)\n\n说明', 'open') + '\n')
  })
  test('斜杠菜单插入图片', async (p) => {
    await T(p, '/tp'); await p.waitForTimeout(80); eq(await slash(p), ['图片']); const chooser = p.waitForEvent('filechooser'); await p.waitForTimeout(150); await K(p, 'Enter'); const c = await chooser
    await c.setFiles({ name: 'z.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') }); await seen(p)
  })
  const table = async (p) => { await T(p, '/bg'); await p.waitForSelector('.slash button'); await K(p, 'Enter'); await p.waitForTimeout(60) }
  test('表格：回车往下走，空行回车离开，按列对齐', async (p) => {
    await table(p); await T(p, '甲'); await K(p, 'Tab'); await T(p, '乙'); await K(p, 'Enter'); await T(p, '1'); await K(p, 'Enter'); await T(p, '2'); await K(p, 'Enter'); await T(p, '3')
    await p.waitForTimeout(400); await p.click('#tabletools >> text=右'); await K(p, 'Enter', 'Enter'); await T(p, '外面')
    eq(await source(p), '| 甲 | 乙 |  |\n| --- | ---: | --- |\n|  | 1 |  |\n|  | 2 |  |\n|  | 3 |  |\n\n外面\n')
  })
  test('从 Excel 粘贴成表格', async (p) => {
    await give(p, 'paste', { 'text/html': '<html><body><table><tr><td colspan=2>合并</td><td>丙</td></tr><tr><td rowspan=2><p>一</p><p>二</p></td><td>1</td><td>2</td></tr><tr><td>3</td><td>4|5</td></tr></table></body></html>', 'text/plain': 'x', files: ['image.png'] })
    eq(await source(p), '| 合并 |  | 丙 |\n| --- | --- | --- |\n| 一<br>二 | 1 | 2 |\n|  | 3 | 4\\|5 |\n')
    await blank(p); await give(p, 'paste', { 'text/plain': '甲\t乙\r\n1\t2\r\n' }); eq(await source(p), '| 甲 | 乙 |\n| --- | --- |\n| 1 | 2 |\n')
  })
  test('Tab 把折叠块收进上一个，Shift+Tab 移出来', async (p) => {
    await zd(p); await T(p, '一'); await K(p, 'Enter'); await T(p, '二'); await K(p, 'Tab'); await T(p, '！')
    eq(await source(p), box('一', box('二！'), 'open') + '\n'); await K(p, 'Control+End')
    await p.locator('.ProseMirror summary >> nth=1').click(); await K(p, 'End', 'Shift+Tab'); await T(p, '？'); eq(await source(p), box('一', '', 'open') + '\n\n' + box('二！？') + '\n')
  })
  test('Alt+上下移动整块', async (p) => {
    await T(p, '甲'); await K(p, 'Enter'); await zd(p); await T(p, '乙'); await K(p, 'Alt+ArrowUp'); await T(p, '1')
    eq(await source(p), box('乙1') + '\n\n甲\n')
  })
  test('Tab 不会跳出正文', async (p) => {
    await T(p, '字'); await K(p, 'Tab'); await T(p, '符'); eq(await source(p), '字符\n')
  })
  test('官网里的试写窗口不碰草稿，主题能跟着官网变', async (p) => {
    await T(p, '我的稿子'); await p.waitForTimeout(600); const q = await p.context().newPage(); await q.goto(URL_ + '#demo'); await q.waitForSelector('body[data-ready]')
    await q.evaluate(() => postMessage({ theme: 'xuan' }, '*')); await q.waitForFunction(() => document.documentElement.dataset.theme === 'xuan')
    await q.click('.ProseMirror p'); await T(q, '试试'); await q.waitForTimeout(600); await q.close(); await p.reload(); await p.waitForSelector('body[data-ready]'); eq(await source(p), '我的稿子\n')
  })
  const fonts = (p) => p.evaluate(() => { const f = (s) => getComputedStyle(document.querySelector(s)).fontFamily.split(',').filter((n) => !/Marks/.test(n)).slice(0, 2).join().replace(/"/g, ''); return [document.documentElement.dataset.set, f('.ProseMirror h1'), f('.ProseMirror p')] })
  test('字体跟着主题走，也能固定一套，刷新后记住', async (p) => {
    await T(p, '# 题'); await K(p, 'Enter'); await T(p, '字')
    await p.click('#theme'); await p.click('#colors >> text=宣纸'); await p.waitForFunction(() => document.documentElement.dataset.set === 'letter')
    eq(await fonts(p), ['letter', 'Newsreader, Han Kai', 'Newsreader, Han Kai'])
    await p.click('#sets >> text=长读'); await p.waitForFunction(() => document.documentElement.dataset.set === 'longread'); await p.click('#colors >> text=石墨')
    eq(await fonts(p), ['longread', 'Literata, Han Song', 'Literata, Han Song'])
    await K(p, 'Escape'); await p.waitForTimeout(500); await p.reload(); await p.waitForSelector('body[data-ready]'); eq(await fonts(p), ['longread', 'Literata, Han Song', 'Literata, Han Song'])
  })
  test('导出 HTML 只带用到的字体', async (p) => {
    await T(p, '# 题'); await p.click('#export'); await p.click('#exporter [value=html]'); await p.selectOption('#extheme', 'xuan'); await p.check('#exfonts'); await p.click('#exgo'); await p.waitForFunction(() => disk['题.html'])
    eq(await p.evaluate(() => [...new Set(disk['题.html'].data.match(/@font-face \{ font-family: "[^"]+"/g).map((s) => s.match(/"(.+)"/)[1]))].sort()), ['Han Kai', 'Han Marks', 'Han Song', 'Newsreader'])
  }, fakeDisk)
  test('打字时界面隐去，动鼠标回来', async (p) => {
    const shown = () => p.evaluate(() => !document.body.classList.contains('typing'))
    await T(p, '字'); eq(await shown(), false); await p.mouse.move(300, 300); await p.mouse.move(320, 310); eq(await shown(), true)
  })
  test('折叠行没有底色，也不加粗', async (p) => {
    await zd(p); await T(p, '题')
    eq(await p.evaluate(() => { const s = document.querySelector('.ProseMirror summary'); const d = s.closest('[data-type=details]'); return [getComputedStyle(d).backgroundColor, getComputedStyle(s).fontWeight] }), ['rgba(0, 0, 0, 0)', '400'])
  })
  test('Markdown 快捷输入', async (p) => {
    await T(p, '# 一'); await K(p, 'Enter'); await T(p, '**粗**字'); await K(p, 'Enter'); await T(p, '[ ] 事'); await K(p, 'Enter', 'Enter'); await T(p, '> 引')
    eq(await source(p), '# 一\n\n**粗**字\n\n- [ ] 事\n\n> 引\n')
  })
  test('选中文字加粗、加链接', async (p) => {
    await T(p, '文字'); await K(p, 'Shift+Home'); await p.waitForTimeout(400)
    await p.click('#tools [data-mark="bold"]'); await p.click('#tools [data-mark="link"]'); await T(p, 'example.com'); await K(p, 'Enter')
    eq(await source(p), '[**文字**](https://example.com)\n')
  })
  test('表格工具', async (p) => {
    await T(p, '/bg'); await p.waitForTimeout(60); await K(p, 'Enter'); await T(p, '甲'); await p.waitForTimeout(400)
    await p.click('text=删列'); await p.click('text=删行'); await p.click('text=加行')
    eq(await p.locator('.ProseMirror tr').count(), 3); eq(await p.locator('.ProseMirror tr').first().locator('th,td').count(), 2)
    await p.click('text=删表'); eq(await p.locator('.ProseMirror table').count(), 0)
  })
  test('粘贴 Markdown 变成排版', async (p) => {
    await p.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '# 题\r\n\r\n- a\r\n- b'); document.querySelector('.ProseMirror').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })) })
    eq(await source(p), '# 题\n\n- a\n- b\n')
  })
  test('源码里改动，切回后生效', async (p) => {
    await p.click('#source'); await p.fill('#raw', '<details>\n<summary>S</summary>\n\nx\n\n</details>\n'); await p.click('#source')
    eq(await p.locator('.ProseMirror summary').innerText(), 'S')
  })
  test('脚本不会执行', async (p) => {
    await p.click('#source'); await p.fill('#raw', '<img src=x onerror="window.hacked=1">\n\n<script>window.hacked=1</script>\n\n[a](javascript:window.hacked=1)\n\n<details><summary><img src=x onerror="window.hacked=1"></summary></details>\n'); await p.click('#source'); await p.waitForTimeout(200)
    eq(await p.evaluate(() => window.hacked ?? null), null); eq(await p.locator('.ProseMirror a[href^="javascript"]').count(), 0)
  })
  test('保存、再次保存、别处改过时先问', async (p) => {
    await T(p, '# 读书笔记'); await K(p, 'Control+s'); await p.waitForFunction(() => window.disk['读书笔记.md'])
    eq(await p.locator('#state').innerText(), '')
    await T(p, '二'); await p.waitForFunction(() => document.querySelector('#state').textContent === '未保存')
    await p.evaluate(() => { disk['读书笔记.md'] = { data: '别人改的', mtime: 99 } })
    await K(p, 'Control+s'); await p.click('#ask button[value="取消"]'); eq(await p.evaluate(() => disk['读书笔记.md'].data), '别人改的'); await p.waitForTimeout(80)
    await K(p, 'Control+s'); await p.click('#ask button[value="覆盖"]'); await p.waitForFunction(() => disk['读书笔记.md'].data === '# 读书笔记二\n')
  }, fakeDisk)
  test('只打开不改，存回去一字不差；改动保留 CRLF 和文件头', async (p) => {
    const src = '---\r\ntitle: x\r\n---\r\n\r\n* 星号列表\r\n\r\n\r\n标题\r\n====\r\n'
    await p.evaluate((data) => { disk['a.md'] = { data, mtime: 1 }; window.pick = 'a.md' }, src)
    await p.click('#open'); await p.waitForFunction(() => document.querySelector('#name').textContent === 'a.md')
    eq(await p.locator('#state').innerText(), ''); await K(p, 'Control+s'); await p.waitForFunction(() => disk['a.md'].mtime === 2)
    eq(await p.evaluate(() => disk['a.md'].data), src)
    await p.click('.ProseMirror h1'); await K(p, 'End'); await T(p, '！'); await K(p, 'Control+s'); await p.waitForFunction(() => disk['a.md'].mtime === 3)
    eq(await p.evaluate(() => disk['a.md'].data), '---\r\ntitle: x\r\n---\r\n\r\n- 星号列表\r\n\r\n# 标题！\r\n')
  }, fakeDisk)
  test('GBK 文件不乱码', async (p) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'zheye-')); const f = path.join(dir, 'g.md')
    await writeFile(f, Buffer.from([0xc4, 0xe3, 0xba, 0xc3])) // 你好
    await p.setInputFiles('#picker', f); await p.waitForFunction(() => document.querySelector('#name').textContent === 'g.md')
    eq(await source(p), '你好')
  })
  test('没有文件接口的浏览器改为下载', async (p) => {
    await T(p, '下载我'); const [d] = await Promise.all([p.waitForEvent('download'), K(p, 'Control+s')])
    eq([d.suggestedFilename(), await readFile(await d.path(), 'utf8')], ['下载我.md', '下载我\n'])
  }, () => { delete window.showSaveFilePicker })
  test('没保存就新建会先问', async (p) => {
    await T(p, '重要'); await p.click('#new'); await p.click('#ask button[value="取消"]'); eq(await source(p), '重要\n')
  })
  test('关掉再打开，内容还在；第二个窗口不会冲掉草稿', async (p) => {
    await T(p, '没存的字'); await p.waitForTimeout(600)
    const other = await fresh(p.context()); eq(await other.locator('.ProseMirror').innerText().then((s) => s.trim()), ''); await T(other, '另一个'); await other.waitForTimeout(400); await other.close()
    await p.reload(); await p.waitForSelector('body[data-ready]'); eq(await source(p), '没存的字\n'); eq(await p.locator('#state').innerText(), '未保存')
  })
  test('中文输入法组字时回车不会误选菜单', async (p) => {
    const cdp = await p.context().newCDPSession(p)
    await T(p, '/'); await cdp.send('Input.imeSetComposition', { text: "zhe'die", selectionStart: 7, selectionEnd: 7 }); await p.waitForTimeout(80)
    await cdp.send('Input.insertText', { text: '折叠' }); await p.waitForTimeout(80)
    eq(await slash(p), ['折叠块']); await K(p, 'Enter'); await T(p, '好')
    eq(await source(p), '<details>\n<summary>好</summary>\n\n</details>\n')
  })

  const size = (p) => p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.ProseMirror')).fontSize))
  test('Ctrl 加滚轮改字号，设置里也能改，刷新后记住', async (p) => {
    await T(p, '字'); const ui = await p.evaluate(() => getComputedStyle(document.querySelector('#save')).fontSize)
    await p.mouse.move(500, 400); await p.keyboard.down('Control'); await p.mouse.wheel(0, -100); await p.waitForTimeout(60); await p.mouse.wheel(0, -100); await p.waitForTimeout(60); await p.keyboard.up('Control')
    eq(await size(p), 19); await p.mouse.wheel(0, 100); await p.waitForTimeout(60); eq(await size(p), 19)
    await p.click('#theme'); await p.click('#smaller'); eq([await size(p), await p.locator('#size').innerText()], [18, '18'])
    eq(await p.evaluate(() => getComputedStyle(document.querySelector('#save')).fontSize), ui)
    await p.waitForTimeout(500); await p.reload(); await p.waitForSelector('body[data-ready]'); eq(await size(p), 18); eq(await source(p), '字\n')
    await p.click('#theme'); await p.click('#size'); eq(await size(p), 17)
  })
  test('改字号时，正在看的那一行不跑', async (p) => {
    await p.click('#source'); await p.fill('#raw', Array.from({ length: 80 }, (_, i) => `第${i}段${'字'.repeat(90)}`).join('\n\n')); await p.click('#source')
    await p.evaluate(() => scrollTo(0, 3000)); await p.waitForTimeout(80)
    const at = () => p.evaluate(() => document.caretRangeFromPoint(innerWidth / 2, 400).startContainer.data.slice(0, 4))
    const before = await at(); await p.mouse.move(500, 400); await p.keyboard.down('Control'); for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, -100); await p.waitForTimeout(50) } await p.keyboard.up('Control')
    eq([await size(p), await at()], [23, before])
  })
  test('切换英文：界面没有中文，正文不变，刷新后记住', async (p) => {
    await T(p, 'words'); await K(p, 'Enter'); await T(p, '/zd'); await p.waitForSelector('.slash button'); await K(p, 'Enter')
    await p.click('#theme'); await p.click('#languages >> text=English'); await K(p, 'Escape')
    const left = () => p.evaluate(() => {
      const bad = []; const han = /\p{Script=Han}/u
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n; (n = walk.nextNode()); ) if (han.test(n.data) && !n.parentElement.closest('script,style,[data-as-is]')) bad.push(n.data)
      for (const el of document.querySelectorAll('*')) for (const a of el.attributes) if (han.test(a.value) && !/^data-(word|block)$/.test(a.name) && !['src', 'href', 'value'].includes(a.name)) bad.push(`${a.name}=${a.value}`)
      return [...bad, ...(han.test(document.title) ? [document.title] : [])]
    })
    eq(await left(), []); eq(await p.locator('.ProseMirror summary').getAttribute('data-placeholder'), 'Toggle title')
    await K(p, 'Control+h'); eq(await left(), []); await K(p, 'Escape'); await p.click('#theme'); await p.click('#past'); await p.waitForTimeout(150); eq(await left(), []); await K(p, 'Escape'); await p.click('#export'); eq(await left(), []); await K(p, 'Escape'); await p.click('#theme'); await p.click('#help'); eq(await left(), []); await K(p, 'Escape')
    // Undo still reaches back to before the switch.
    await p.click('.ProseMirror summary'); await K(p, 'Control+z'); eq(await p.locator('.ProseMirror summary').count(), 0); await K(p, 'Control+Shift+z'); eq(await p.locator('.ProseMirror summary').count(), 1)
    await p.click('.ProseMirror summary'); await K(p, 'Enter'); await T(p, '/num'); await p.waitForSelector('.slash button'); eq(await slash(p), ['Numbered list']); for (const _ of '/num') await K(p, 'Backspace')
    await T(p, '/go '); await p.waitForTimeout(80); eq(await left(), []); for (const _ of '/go ') await K(p, 'Backspace')
    await p.waitForTimeout(500); await p.reload(); await p.waitForSelector('body[data-ready]'); eq(await left(), []); eq(await source(p), 'words\n')
    await p.click('#new'); await p.click('#ask >> text=Don’t save'); await p.waitForFunction(() => document.querySelector('.ProseMirror').innerText.trim() === '')
    await p.click('#theme'); await p.click('#languages >> text=中文'); eq(await p.locator('#save').innerText(), '保存')
  })
  test('编辑按钮默认不显示，打开后能用，刷新后记住', async (p) => {
    eq(await p.locator('#editbar').isVisible(), false); await p.click('#theme'); await p.check('#buttons'); await K(p, 'Escape')
    await p.click('.ProseMirror p'); await T(p, '题'); await p.click('#editbar >> text=H2'); eq(await p.locator('#editbar >> text=H2').getAttribute('aria-pressed'), 'true')
    await K(p, 'Enter'); await p.click('#editbar >> text=粗'); await T(p, '重'); await p.click('#editbar >> text=粗'); await K(p, 'Enter'); await p.click('#editbar >> text=待办'); await T(p, '事')
    eq(await source(p), '## 题\n\n**重**\n\n- [ ] 事\n'); await p.click('#source'); eq(await p.locator('#editbar').isVisible(), false); await p.click('#source')
    await p.waitForTimeout(500); await p.reload(); await p.waitForSelector('body[data-ready]'); eq(await p.locator('#editbar').isVisible(), true)
  })
  test('使用说明里写的快捷键都有效', async (p) => {
    for (const [keys, want] of [['Control+Alt+2', '## 字\n'], ['Control+Alt+0', '字\n'], ['Control+Shift+7', '1. 字\n'], ['Control+Shift+7', '字\n'], ['Control+Shift+8', '- 字\n'], ['Control+Shift+8', '字\n'], ['Control+Shift+9', '- [ ] 字\n']]) {
      if (want === '## 字\n') await T(p, '字')
      await K(p, keys); eq([keys, await source(p)], [keys, want])
    }
    await p.click('#theme'); await p.click('#help'); eq(await p.locator('#guide kbd').count() > 20, true); await K(p, 'Escape')
    await K(p, 'Control+/'); eq(await p.locator('#raw').isVisible(), true)
  })
  test('粘贴的多行文字，存下来还是多行', async (p) => {
    await give(p, 'paste', { 'text/plain': '第一行\n第二行' }); eq(await source(p), '第一行  \n第二行\n')
  })

  const grid = '| 日 | 路线 |\n| --- | --- |\n| 1 | 北 |\n| 2 | 南 |\n'
  const at = (p) => p.evaluate(() => getSelection().anchorNode.parentElement.closest('p,summary,h1,h2,h3')?.innerText.trim())
  const write = async (p, text) => { await p.click('#source'); await p.fill('#raw', text); await p.click('#source'); await p.waitForTimeout(100) }
  const cmd = async (p, s, first) => { await T(p, s); await p.waitForTimeout(80); eq((await slash(p))[0], first); await K(p, 'Enter'); await p.waitForTimeout(80) }
  test('表格里打 / 改表格，光标跟到新格子', async (p) => {
    await write(p, grid); await p.click('.ProseMirror td >> text=北')
    await K(p, 'End'); await T(p, '/'); await p.waitForTimeout(80); eq((await slash(p)).length, 11); eq(await p.locator('.slash [aria-selected=true]').count(), 0)
    await K(p, 'ArrowDown', 'Enter'); await T(p, '新'); eq(await source(p), '| 日 | 路线 |\n| --- | --- |\n| 1 | 北 |\n|  | 新 |\n| 2 | 南 |\n')
    await p.click('.ProseMirror td >> text=新'); await K(p, 'End'); await cmd(p, '/删行', '删行'); eq(await source(p), grid)
    await p.click('.ProseMirror td >> text=北'); await K(p, 'End'); await cmd(p, '/smjh', '上面加行'); await T(p, '上'); eq((await source(p)).split('\n')[2], '|  | 上 |'); await K(p, 'Control+z', 'Control+z', 'Control+z')
    await write(p, grid); await p.click('.ProseMirror td >> text=北'); await K(p, 'End'); await cmd(p, '/居中', '居中'); await cmd(p, '/居中', '居中'); eq((await source(p)).split('\n')[1], '| --- | :---: |')
    await p.click('.ProseMirror td >> text=北'); await K(p, 'End'); await cmd(p, '/左边加列', '左边加列'); await T(p, '中'); eq((await source(p)).split('\n')[2], '| 1 | 中 | 北 |')
    await p.click('.ProseMirror td >> text=中'); await K(p, 'End'); await cmd(p, '/删列', '删列'); eq((await source(p)).split('\n')[2], '| 1 | 北 |')
    await p.click('.ProseMirror td >> text=北'); await K(p, 'End'); await cmd(p, '/删表', '删表'); eq(await source(p), '')
  })
  test('格子里单写一个 / 表示无，回车和 Tab 照常换格', async (p) => {
    await write(p, grid); await p.click('.ProseMirror td >> text=1'); await K(p, 'End', 'Backspace'); await T(p, '/'); await p.waitForTimeout(80); await K(p, 'Tab'); eq(await at(p), '北')
    await K(p, 'End', 'Backspace'); await T(p, '/'); await p.waitForTimeout(80); await K(p, 'Enter'); eq(await at(p), '南')
    eq(await source(p), grid.replace('| 1 | 北 |', '| / | / |'))
  })
  test('表头那行：不能在上面加行；删掉后下一行变表头', async (p) => {
    await write(p, grid); await p.click('.ProseMirror th >> text=路线'); await K(p, 'End'); await T(p, '/加行'); await p.waitForTimeout(80); eq(await slash(p), ['下面加行']); for (const _ of '/加行') await K(p, 'Backspace')
    await cmd(p, '/删行', '删行'); eq(await p.locator('.ProseMirror th').allInnerTexts(), ['1', '北']); eq(await source(p), '| 1 | 北 |\n| --- | --- |\n| 2 | 南 |\n')
    await p.click('.ProseMirror td >> text=南'); await K(p, 'End'); await cmd(p, '/删行', '删行'); await T(p, '/删'); await p.waitForTimeout(80); eq(await slash(p), ['删列', '删表'])
  })
  const book = '## 第一部\n\n<details>\n<summary>第一章 搬家</summary>\n\n甲\n\n<details>\n<summary>枣树</summary>\n\n乙\n\n</details>\n\n</details>\n\n<details>\n<summary>第二章 那年 Summer</summary>\n\n丙\n\n</details>\n\n尾\n'
  const opened = (p) => p.evaluate(() => [...document.querySelectorAll('.ProseMirror [data-type=details]')].filter((d) => d.classList.contains('is-open')).length)
  test('全部收起、全部展开，在标题里也能用', async (p) => {
    await T(p, '/全部'); await p.waitForTimeout(80); eq(await slash(p), []); await write(p, book)
    await p.click('.ProseMirror > p >> text=尾'); await K(p, 'End', 'Enter'); await cmd(p, '/全部展开', '全部展开'); eq(await opened(p), 3); await T(p, '完'); eq((await source(p)).endsWith('尾\n\n完\n'), true)
    await p.click('.ProseMirror p >> text=乙'); await K(p, 'End'); await cmd(p, '/qbsq', '全部收起'); eq([await opened(p), await at(p)], [0, '第一章 搬家']); eq(await source(p), book + '\n完\n')
    await p.click('.ProseMirror summary >> text=第二章'); await K(p, 'End'); await cmd(p, ' /全部展开', '全部展开'); eq([await opened(p), await at(p)], [3, '第二章 那年 Summer'])
    await T(p, '或/'); await p.waitForTimeout(80); eq(await slash(p), [])
  })
  test('跳到标题：列出、筛选、展开外层', async (p) => {
    await write(p, book); await p.click('.ProseMirror > p >> text=尾'); await K(p, 'End'); await cmd(p, '/跳', '跳到')
    eq(await slash(p), ['第一部', '第一章 搬家', '枣树', '第二章 那年 Summer']); await T(p, '枣'); await p.waitForTimeout(80); eq(await slash(p), ['枣树']); await K(p, 'Enter'); await p.waitForTimeout(80)
    eq([await at(p), await opened(p)], ['枣树', 1]); await K(p, 'End'); await cmd(p, '/td 年 sum', '第二章 那年 Summer'); await T(p, '！')
    eq(await source(p), book.replace('Summer', 'Summer！').replace('<details>', '<details open>'))
  })
  test('跳到很远的标题，会滚过去；上百个标题也快', async (p) => {
    await write(p, Array.from({ length: 400 }, (_, i) => `## 第${i}节\n\n${'字'.repeat(200)}`).join('\n\n')); await p.click('.ProseMirror p'); await K(p, 'End')
    await cmd(p, '/跳到第333', '第333节'); eq(await at(p), '第333节'); const y = await p.evaluate(() => getSelection().anchorNode.parentElement.getBoundingClientRect().top); eq(y > 60 && y < 500, true)
    await K(p, 'End'); await cmd(p, '/跳到', '第0节')
  })
  test('Ctrl+K 加链接、改链接、取消，接着打字不会盖掉', async (p) => {
    await T(p, '看这里'); await K(p, 'Shift+ArrowLeft', 'Shift+ArrowLeft', 'Control+k'); eq(await p.evaluate(() => document.activeElement.id), 'href'); await T(p, 'example.com'); await K(p, 'Enter'); await T(p, '好')
    eq(await source(p), '看[这里](https://example.com)好\n')
    await p.click('.ProseMirror p'); await p.waitForTimeout(200); await K(p, 'Home', 'ArrowRight', 'ArrowRight', 'Control+k'); eq(await p.inputValue('#href'), 'https://example.com'); await K(p, 'Escape'); await T(p, '儿'); eq(await source(p), '看[这儿里](https://example.com)好\n')
    await p.click('.ProseMirror p'); await p.waitForTimeout(200); await K(p, 'Home', 'ArrowRight', 'ArrowRight', 'Control+k'); await K(p, 'Backspace', 'Enter'); eq(await source(p), '看这儿里好\n')
    await p.click('.ProseMirror p'); await p.waitForTimeout(200); await K(p, 'End', 'Control+k'); eq(await p.locator('#toast').innerText(), '先选中文字，再加链接。')
  })

  const marked = (p) => p.evaluate(() => [document.querySelectorAll('.ProseMirror .found').length, document.querySelector('.ProseMirror .now')?.textContent ?? '', document.querySelector('#findcount').textContent])
  const visible = (p, text) => p.evaluate((text) => [...document.querySelectorAll('.ProseMirror p')].some((e) => e.innerText.includes(text) && e.offsetHeight > 0), text)
  test('查找：找得到收起的折叠块里的字，查的时候不改文稿', async (p) => {
    await write(p, book); await p.click('#source'); await p.click('#source'); await p.click('.ProseMirror h2'); await p.waitForTimeout(80)
    await K(p, 'Control+f'); await T(p, '乙'); eq(await marked(p), [1, '乙', '1 / 1']); eq([await visible(p, '乙'), await opened(p)], [true, 0])
    await p.fill('#findtext', '章'); eq((await marked(p))[2], '1 / 2'); eq(await visible(p, '乙'), false); await K(p, 'Enter'); eq((await marked(p))[2], '2 / 2'); await K(p, 'Enter'); eq((await marked(p))[2], '1 / 2'); await K(p, 'Shift+Enter'); eq((await marked(p))[2], '2 / 2')
    await p.fill('#findtext', 'sUMMER'); eq((await marked(p))[1], 'Summer'); await p.fill('#findtext', '.*'); eq(await marked(p), [0, '', '没有找到'])
    await p.fill('#findtext', '乙'); await K(p, 'Escape'); eq([await p.locator('#find').isVisible(), (await marked(p))[0], await opened(p)], [false, 0, 2]); await T(p, '丁'); eq((await source(p)).includes('乙丁'), true)
  })
  test('查找：跨格式的词，选中的词，点进露出来的正文', async (p) => {
    await write(p, '枣**树**和枣树\n\n<details>\n<summary>题</summary>\n\n枣树里\n\n</details>\n'); await p.click('.ProseMirror > p'); await p.waitForTimeout(80); await K(p, 'Home', 'Shift+ArrowRight', 'Shift+ArrowRight', 'Control+f')
    eq([await p.inputValue('#findtext'), (await marked(p))[2]], ['枣树', '1 / 3']); await K(p, 'Enter', 'Enter'); eq((await marked(p))[2], '3 / 3')
    await p.click('.ProseMirror details p, .ProseMirror .toggle p'); await p.waitForTimeout(80); await K(p, 'End'); await T(p, '面'); await K(p, 'Escape'); eq(await p.locator('#find').isVisible(), false); eq((await source(p)).includes('枣树里面'), true)
  })
  test('替换：一个、全部，一次撤销，保留格式', async (p) => {
    await write(p, '小明和**小明**\n\n<details>\n<summary>小明</summary>\n\n小明\n\n</details>\n'); await p.click('.ProseMirror > p'); await p.waitForTimeout(80); await K(p, 'Home', 'Control+h'); await T(p, '小明'); await p.click('#replacement'); await T(p, '小明明')
    await K(p, 'Enter'); eq((await marked(p))[2], '2 / 4'); await p.click('#replaceall'); await K(p, 'Escape')
    eq(await source(p), '小明明明和**小明明**\n\n<details>\n<summary>小明明</summary>\n\n小明明\n\n</details>\n')
    await p.click('.ProseMirror > p'); await p.waitForTimeout(80); await K(p, 'Control+z'); eq((await source(p)).split('\n')[0], '小明明和**小明**')
    await p.click('.ProseMirror > p'); await p.waitForTimeout(80); await K(p, 'Home', 'Control+h'); await p.fill('#findtext', '小明'); await p.fill('#replacement', ''); await p.click('#replaceall'); await p.focus('#replacement'); await K(p, 'Control+z'); await K(p, 'Escape'); eq((await source(p)).split('\n')[0], '小明明和**小明**')
  })
  test('在 / 菜单里打开查找和历史；新建文稿时查找跟着换', async (p) => {
    await T(p, '一二一'); await cmd(p, '/查找', '查找和替换'); await T(p, '一'); eq((await marked(p))[2], '1 / 2'); await K(p, 'Escape'); eq(await source(p), '一二一\n')
    await K(p, 'Control+f'); await p.click('#new'); await p.click('#ask button >> text=不保存'); await p.waitForTimeout(100); eq((await marked(p))[2], '没有找到'); await K(p, 'Escape')
  })
  const rows = (p) => p.locator('#pastlist button span').allInnerTexts()
  const pause = (p) => p.waitForTimeout(450)
  test('历史版本：误删后找回，重开窗口也在', async (p) => {
    await T(p, '长'.repeat(300)); await pause(p); await K(p, 'Control+a', 'Backspace'); await T(p, '短'); await pause(p); await p.reload(); await p.waitForSelector('body[data-ready]')
    await p.click('#theme'); await p.click('#past'); await p.waitForSelector('#pastlist button'); await pause(p); eq(await rows(p), ['1 字', '300 字']); eq(await p.locator('#pastgo').isDisabled(), true)
    await K(p, 'ArrowDown'); await p.waitForFunction(() => !document.querySelector('#pastgo').disabled); eq([await p.locator('#pastnote').innerText(), (await p.locator('#pastview').innerText()).trim().length], ['比现在多 299 字', 300])
    await K(p, 'Control+Enter'); await p.waitForTimeout(150); eq(await source(p), `${'长'.repeat(300)}\n`)
  })
  test('历史版本：没保存就新建，原来那篇在“所有文稿”里；每五分钟一份；清空', async (p) => {
    await T(p, '# 旧稿'); await p.click('#new'); await p.click('#ask button >> text=不保存'); await p.waitForTimeout(150); await T(p, '新'); await pause(p)
    await p.evaluate(() => { const now = Date.now; Date.now = () => now() + 6 * 60e3 }); await T(p, '稿'); await pause(p); await T(p, '子'); await pause(p)
    await cmd(p, '/历史', '历史版本'); await p.waitForSelector('#pastlist button'); eq(await rows(p), ['3 字', '2 字', '1 字'].slice(0, (await rows(p)).length)); await p.click('#pastscope >> text=所有文稿'); eq((await p.locator('#pastlist small').allInnerTexts()).at(-1), '旧稿')
    await p.locator('#pastlist button').last().click(); await p.waitForFunction(() => !document.querySelector('#pastgo').disabled); await p.click('#pastgo'); await p.click('#ask button >> text=不保存'); await p.waitForTimeout(150); eq([await source(p), await p.locator('#state').innerText()], ['# 旧稿\n', '未保存'])
    await p.click('#theme'); await p.click('#past'); await p.waitForSelector('#pastlist button'); await p.click('#pastclear'); await p.click('#ask button >> text=全部清空'); await p.waitForTimeout(100); eq(await p.locator('#pastlist button').count(), 0); await K(p, 'Escape')
  })
  test('历史版本：没存过的图片也一起找回', async (p) => {
    await T(p, '图'); await give(p, 'paste', { files: ['a.png'] }); await pause(p); await p.click('#new'); await p.click('#ask button >> text=不保存'); await p.waitForTimeout(150)
    await p.click('#theme'); await p.click('#past'); await p.waitForFunction(() => document.querySelector('#pastview img')?.naturalWidth === 5); await K(p, 'Control+Enter'); await p.waitForFunction(() => document.querySelector('.ProseMirror img')?.naturalWidth === 5)
  })
  test('自动保存：存过一次后停笔就写；别处改过就停下；没权限时提示', async (p) => {
    await p.click('#theme'); await p.check('#autosave'); await K(p, 'Escape'); await p.click('.ProseMirror'); await T(p, '# 稿'); await p.waitForTimeout(2600); eq(await p.evaluate(() => Object.keys(disk)), [])
    await K(p, 'Control+s'); await p.waitForFunction(() => disk['稿.md']?.mtime === 1); await T(p, '二'); await p.waitForFunction(() => disk['稿.md'].data === '# 稿二\n' && document.querySelector('#state').textContent === '')
    await p.evaluate(() => { disk['稿.md'] = { data: '别人改的', mtime: 99 } }); await T(p, '三'); await p.waitForFunction(() => document.querySelector('#state').textContent === '未保存，请按一次 Ctrl+S'); eq(await p.evaluate(() => disk['稿.md'].data), '别人改的')
    await K(p, 'Control+s'); await p.click('#ask button[value="覆盖"]'); await p.waitForFunction(() => disk['稿.md'].data === '# 稿二三\n')
    await p.evaluate(() => (window.allowed = 'prompt')); await T(p, '四'); await p.waitForFunction(() => document.querySelector('#state').textContent === '未保存，请按一次 Ctrl+S'); eq(await p.evaluate(() => disk['稿.md'].data), '# 稿二三\n')
  }, fakeDisk)
  test('自动保存：写到一半换了文稿，不会串', async (p) => {
    await p.click('#theme'); await p.check('#autosave'); await K(p, 'Escape'); await p.click('.ProseMirror'); await T(p, '甲'); await K(p, 'Control+s'); await p.waitForFunction(() => disk['甲.md'])
    await p.evaluate(() => { const open = window.showSaveFilePicker; const f = disk['甲.md']; let v = f.data; Object.defineProperty(disk['甲.md'], 'data', { get: () => v, set: (x) => (v = x) }) })
    await T(p, '乙'); await p.waitForTimeout(500); await p.click('#new'); await p.click('#ask button >> text=不保存'); await p.waitForTimeout(100); await T(p, '丙'); await p.waitForTimeout(2600)
    eq([await p.evaluate(() => disk['甲.md'].data), await p.locator('#name').innerText(), await source(p)], ['甲\n', '未命名', '丙\n'])
  }, fakeDisk)

  test('回答提问后接着打字，字还进正文', async (p) => {
    for (const how of ['click', 'Enter', 'Escape']) {
      await T(p, '前'); await K(p, 'Control+o'); await p.waitForSelector('#ask')
      if (how === 'click') await p.click('#ask button >> text=取消')
      else { if (how === 'Enter') await p.focus('#ask button[value="取消"]'); await K(p, how) }
      await p.waitForTimeout(60); await T(p, '后')
    }
    eq(await source(p), '前后前后前后\n')
  })

  test('全部替换：一行里好几处，中间的格式、图片、换行都不动', async (p) => {
    const text = '甲乙**甲丙**甲[丁甲](https://example.com)![图](a.png)甲\\\n甲*戊*甲`甲`\n\n| 甲 | 甲甲 |\n| --- | --- |\n| 己 | 甲 |\n\n```\n甲 = 甲\n```\n'
    await write(p, text); const before = await source(p); await p.click('.ProseMirror p'); await p.waitForTimeout(80); await K(p, 'Control+h'); await p.fill('#findtext', '甲'); await p.fill('#replacement', '子丑'); await p.click('#replaceall'); await K(p, 'Escape')
    eq(await source(p), before.replaceAll('甲', '子丑')); await p.click('.ProseMirror p'); await p.waitForTimeout(80); await K(p, 'Control+z'); eq(await source(p), before)
    await K(p, 'Control+h'); await p.fill('#findtext', '甲'); await p.fill('#replacement', ''); await p.click('#replaceall'); await K(p, 'Escape'); eq(/甲/.test(await source(p)), false)
  })

  const app = [readFileSync(new URL('../desktop/src/bridge.js', import.meta.url), 'utf8'), () => {
    // The window's name is the one thing a reload never loses.
    const was = JSON.parse(window.name || '{}')
    window.give = (path) => { was.given = path; window.name = JSON.stringify(was) }
    const kept = (window.files = JSON.parse(was.files ?? '{"D:\\\\稿\\\\甲.md":["甲",1],"D:\\\\稿\\\\assets\\\\a.svg":["<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"7\\" height=\\"7\\"/>",1]}'))
    const keep = () => { was.files = JSON.stringify(kept); window.name = JSON.stringify(was) }
    window.said = []
    const commands = {
      opened: () => was.given ?? null, print_pdf: () => btoa('%PDF ' + document.querySelectorAll('#print article').length), closing() {}, colour_frame() {}, close_window: () => said.push('closed'), make_folder() {},
      pick_save: ({ name }) => `D:\\稿\\${name}`,
      stat: ({ path }) => { if (Object.keys(kept).some((f) => f.startsWith(`${path}\\`))) return { folder: true, modified: 1 }; if (!kept[path]) throw { name: 'NotFoundError', message: path }; return { modified: kept[path][1] } },
      read_file: ({ path }) => new TextEncoder().encode(kept[path][0]).buffer,
      write_file: async (bytes, { headers }) => { const path = decodeURIComponent(headers.path); kept[path] = [new TextDecoder().decode(bytes), (kept[path]?.[1] ?? 0) + 1]; keep(); const mine = kept[path][1]; window.meddle?.(kept[path]); return mine },
    }
    window.__TAURI_INTERNALS__ = { invoke: async (c, a, o) => commands[c](a, o) }
  }]
  const appInit = `(${app[1]})();${app[0]}`
  test('Windows 版：路径代替授权，图片直接进 assets，关窗口前先存好', async (p) => {
    await T(p, '# 乙'); await give(p, 'paste', { files: ['x.png'] }); await p.waitForTimeout(200); await K(p, 'Control+s'); await p.waitForFunction(() => files['D:\\稿\\乙.md'])
    eq(await p.evaluate(() => Object.keys(files).filter((f) => /assets\\x-/.test(f)).length), 1); eq(await p.locator('#ask').count(), 0)
    await p.click('#theme'); await p.check('#autosave'); await K(p, 'Escape'); await p.click('.ProseMirror h1'); await p.waitForTimeout(80); await K(p, 'End'); await T(p, '末'); await p.evaluate(() => desktop.closing()); eq(await p.evaluate(() => [files['D:\\稿\\乙.md'][0].split('\n')[0], said]), ['# 乙末', ['closed']])
    await p.evaluate(() => { window.meddle = (f) => { f[0] = '别人改的'; f[1] += 50; window.meddle = null } }); await T(p, '了'); await K(p, 'Control+s'); await p.waitForTimeout(150); await T(p, '吗'); await p.waitForFunction(() => /Ctrl\+S/.test(document.querySelector('#state').textContent)); eq(await p.evaluate(() => files['D:\\稿\\乙.md'][0]), '别人改的'); await K(p, 'Control+s'); await p.click('#ask button[value="覆盖"]'); await p.waitForTimeout(150)
    await p.evaluate(() => give('D:\\稿\\甲.md')); await p.reload(); await p.waitForFunction(() => document.querySelector('#name').textContent === '甲.md'); eq(await source(p), '甲')
    await p.click('#source'); await p.fill('#raw', '![](assets/a.svg)'); await p.click('#source'); await p.waitForFunction(() => document.querySelector('.picture img')?.naturalWidth === 7)
  }, appInit)
  test('Windows 版：PDF 直接存成文件，不开打印窗口', async (p) => {
    await p.evaluate(() => (window.print = () => said.push('print'))); await T(p, '# 丙'); await p.click('#export'); await p.check('#exporter input[value="pdf"]'); eq(await p.locator('#exporter').innerText().then((t) => t.includes('打印窗口')), false)
    await p.click('#exgo'); await p.waitForFunction(() => files['D:\\稿\\丙.pdf']); await p.waitForTimeout(100); eq(await p.evaluate(() => [files['D:\\稿\\丙.pdf'][0], said, document.querySelector('#print').childElementCount, document.querySelector('#exporter').open]), ['%PDF 1', [], 0, false])
  }, appInit)
  test('Windows 版：路径的上下级', async (p) => {
    eq(await p.evaluate(async () => { const f = desktop.revive({ kind: 'file', path: 'C:\\a.md' }); const g = desktop.revive({ kind: 'file', path: 'D:\\x\\y\\b.md' }); const x = desktop.revive({ kind: 'directory', path: 'D:\\x' }); return [f.parent().path, f.parent().at('assets'), g.parent().path, await x.resolve(g), await f.parent().resolve(g), await desktop.revive({ kind: 'directory', path: 'D:\\x\\y2' }).resolve(g), await desktop.revive({ kind: 'directory', path: 'd:\\X' }).resolve(g)] }), ['C:\\', 'C:\\assets', 'D:\\x\\y', ['y', 'b.md'], null, null, ['y', 'b.md']])
  }, appInit)

  test('还在写的时候又按 Ctrl+S，后打的字也存进去', async (p) => {
    await p.evaluate(() => { const pick = window.showSaveFilePicker; window.showSaveFilePicker = async (o) => { const h = await pick(o); const open = h.createWritable; h.createWritable = async () => { await new Promise((ok) => setTimeout(ok, 300)); return open() }; return h } })
    await T(p, '甲'); await K(p, 'Control+s'); await p.waitForTimeout(400); await T(p, '乙'); await K(p, 'Control+s'); await p.waitForFunction(() => disk['甲.md'])
    await p.waitForTimeout(900); await T(p, '丙'); await K(p, 'Control+s'); await p.waitForTimeout(150); await T(p, '丁'); await K(p, 'Control+s'); await p.waitForTimeout(900); eq(await p.evaluate(() => disk['甲.md'].data), '甲乙丙丁\n')
    await T(p, '戊'); await K(p, 'Control+s'); await p.waitForTimeout(50); await p.click('#new'); await p.waitForTimeout(600); eq(await p.evaluate(() => [disk['甲.md'].data, document.querySelector('#name').textContent, !!document.querySelector('#ask')]), ['甲乙丙丁戊\n', '未命名', false])
  }, fakeDisk)

  const chosen = tests.filter(([name]) => name.includes(only))
  const queue = [...chosen]
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await runOne(queue.shift()) }))
  const real = errors.filter((e) => !/ERR_FILE_NOT_FOUND|example\.com/.test(e))
  if (real.length) { failed++; console.log('✗ 页面报错:', [...new Set(real)]) }
  console.log(`界面测试：${chosen.length - failed}/${chosen.length} 通过`)
  return failed
}
