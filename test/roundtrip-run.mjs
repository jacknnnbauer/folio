import esbuild from 'esbuild'
import { createRequire } from 'node:module'
import { exact, stable, typed } from './roundtrip.mjs'
const { chromium } = createRequire('/')('playwright')

export async function run(browser) {
  const { outputFiles } = await esbuild.build({ entryPoints: ['test/roundtrip.js'], bundle: true, write: false, format: 'iife' })
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
  await page.setContent('<body></body>')
  await page.addScriptTag({ content: outputFiles[0].text })
  let failed = 0
  const check = (name, got, want) => {
    if (got === want) return
    failed++
    console.log(`✗ ${name}\n  want ${JSON.stringify(want)}\n  got  ${JSON.stringify(got)}`)
  }
  for (const [name, src] of Object.entries(exact)) check(name, (await page.evaluate((s) => load(s).md, src)), src)
  for (const [name, src] of Object.entries(stable)) {
    const a = await page.evaluate((s) => load(s), src)
    const b = await page.evaluate((s) => load(s), a.md)
    check(name + '（内容）', b.json, a.json)
    check(name + '（文本）', b.md, a.md)
  }
  for (const text of typed) for (const second of [false, true]) {
    const content = [{ type: 'text', text }]
    if (second) content.unshift({ type: 'text', text: '前' }, { type: 'hardBreak', attrs: { soft: true } })
    const out = await page.evaluate((c) => fromJSON({ type: 'doc', content: [{ type: 'paragraph', content: c }] }), content)
    const back = JSON.parse(await page.evaluate((s) => load(s).json, out))
    const p = back.content[0]
    check(`输入 ${text}${second ? '（第二行）' : ''} → ${JSON.stringify(out)}`,
      JSON.stringify((p.content ?? []).map((n) => n.text ?? n.type)), JSON.stringify(content.map((n) => n.text ?? n.type)))
  }
  await page.close()
  const total = Object.keys(exact).length + Object.keys(stable).length * 2 + typed.length * 2
  console.log(`往返测试：${total - failed}/${total} 通过`)
  return failed
}
if (process.argv[1].endsWith('roundtrip-run.mjs')) {
  const browser = await chromium.launch()
  const failed = await run(browser)
  await browser.close()
  process.exit(failed ? 1 : 0)
}
