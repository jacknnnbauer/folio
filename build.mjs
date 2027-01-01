// Bundles everything into one HTML file that opens with a double click.
import esbuild from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { allTypeCss, setOfTheme, SETS } from './src/type.js'
import { allThemesCss, KEYS, THEMES } from './src/themes.js'

// The name is set once, in name.json.
const name = JSON.parse(await readFile('name.json', 'utf8'))
const named = (s) => s.replace(/\{\{(zh|en|slug)\}\}/g, (_, k) => name[k])

const { outputFiles } = await esbuild.build({
  entryPoints: ['src/main.js'], bundle: true, minify: !process.env.DEBUG, write: false, format: 'iife', target: 'es2022', charset: 'utf8',
  loader: { '.md': 'text', '.css': 'text' }, legalComments: 'none',
})
const read = (name) => readFile(`src/${name}`, 'utf8')
const css = await esbuild.transform(allThemesCss() + allTypeCss() + (await read('content.css')) + (await read('style.css')), { loader: 'css', minify: true, charset: 'utf8' })
let fonts = await read('fonts.css')
for (const [, file] of fonts.matchAll(/url\("([^"]+)"\)/g))
  fonts = fonts.replace(`url("${file}")`, `url(data:font/woff2;base64,${(await readFile(`src/fonts/${file}`)).toString('base64')})`)
// Runs before anything is drawn, so a dark page never flashes white.
const setsByTheme = Object.fromEntries(THEMES.map((t) => [t.id, setOfTheme(t.id)]))
const early = `(function(){var t,s,m=${JSON.stringify(setsByTheme)},d=document.documentElement.dataset;try{t=localStorage.getItem('zheye-theme');s=localStorage.getItem('zheye-set')}catch(e){}d.set=${JSON.stringify(SETS.map((x) => x.id))}.includes(s)?s:m[t]||'study';d.theme=m[t]?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'paper'})()`
const html = named(await read('index.html'))
  .replace('/*THEME*/', () => early)
  .replace('/*FONTS*/', () => fonts)
  .replace('/*CSS*/', () => css.code)
  .replace('/*JS*/', () => named(outputFiles[0].text))
await writeFile(`${name.zh}.html`, html)
if (!process.env.DEBUG) {
  // The website carries the same file, and the same colours.
  await writeFile(`docs/${name.slug}.html`, html)
  const size = (html.length / 1048576).toFixed(1)
  await writeFile('docs/index.html', named(await read('site/index.html')).replace('{{size}}', size))
  await writeFile('README.md', named(await read('site/README.md')))
  const themes = THEMES.map(({ id, name, dark, colors }) => ({ id, name, dark, colors: Object.fromEntries(KEYS.map((k, i) => [k, colors[i]])) }))
  await writeFile('docs/themes.js', `const THEMES = ${JSON.stringify(themes)}\n${await read('site-themes.js')}`)
}
console.log(`${name.zh}.html ${(html.length / 1048576).toFixed(1)} MB`)
