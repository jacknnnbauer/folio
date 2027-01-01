import esbuild from 'esbuild'
import { createRequire } from 'node:module'
const { chromium } = createRequire('/')('playwright')

export async function run(browser, count = 600, show = 2) {
  const { outputFiles } = await esbuild.build({ entryPoints: ['test/portable.js'], bundle: true, write: false, format: 'iife' })
  const parts = 4
  const bad = (await Promise.all(Array.from({ length: parts }, async (_, i) => {
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.log('PAGE ERROR', e.message))
    await page.setContent('<body></body>')
    await page.addScriptTag({ content: outputFiles[0].text })
    const found = await page.evaluate(([a, b]) => portable(a, b), [(i * count) / parts, ((i + 1) * count) / parts])
    await page.close()
    return found
  }))).flat()
  const plain = (s) => s.replace(/\u200b/g, '')
  for (const b of bad.sort((x, y) => x.text.length - y.text.length).slice(0, show)) console.log(`✗ ${b.name} #${b.n}\n${b.text}  想要 ${plain(b.want)}\n  得到 ${plain(b.got)}`)
  console.log(`通用性测试：${count} 篇随机文稿，${new Set(bad.map((b) => b.n)).size} 篇在别处读出来不一样`)
  return new Set(bad.map((b) => b.n)).size
}
if (process.argv[1].endsWith('portable-run.mjs')) {
  const browser = await chromium.launch()
  const failed = await run(browser, +process.argv[2] || 600, +process.argv[3] || 5)
  await browser.close()
  process.exit(failed ? 1 : 0)
}
