// Bundles everything into one HTML file that opens with a double click.
import esbuild from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { EN } from './src/i18n.js'
import { allTypeCss, setOfTheme, SETS } from './src/type.js'
import { allThemesCss, KEYS, THEMES } from './src/themes.js'

// The name is set once, in name.json.
const name = JSON.parse(await readFile('name.json', 'utf8'))
const named = (s) => s.replace(/\{\{(zh|en|slug)\}\}/g, (_, k) => name[k])

const { outputFiles } = await esbuild.build({
  entryPoints: ['src/main.js'], bundle: true, minify: !process.env.DEBUG, write: false, format: 'iife', target: 'es2022', charset: 'utf8',
  loader: { '.md': 'text', '.html': 'text', '.css': 'text' }, legalComments: 'none',
})
const read = (name) => readFile(`src/${name}`, 'utf8')
const css = await esbuild.transform(allThemesCss() + allTypeCss() + (await read('content.css')) + (await read('style.css')), { loader: 'css', minify: true, charset: 'utf8' })
const embedded = async (sheet) => {
  let css = await read(sheet)
  for (const [, file] of css.matchAll(/url\("([^"]+)"\)/g))
    css = css.replace(`url("${file}")`, `url(data:font/woff2;base64,${(await readFile(`src/fonts/${file}`)).toString('base64')})`)
  return css
}
const [fonts, latin] = await Promise.all(['fonts.css', 'latin.css'].map(embedded))
// Runs before anything is drawn, so a dark page never flashes white.
const setsByTheme = Object.fromEntries(THEMES.map((t) => [t.id, setOfTheme(t.id)]))
// The language: the one chosen before, or Chinese for anyone who reads it.
const early = `(function(){var t,s,l,w,m=${JSON.stringify(setsByTheme)},d=document.documentElement.dataset;try{t=localStorage.getItem('zheye-theme');s=localStorage.getItem('zheye-set');l=localStorage.getItem('zheye-lang');w=+localStorage.getItem('zheye-size')}catch(e){}if(/^#demo/.test(location.hash)){w=0;l=location.hash=='#demo-en'?'en':'zh'}document.documentElement.lang=(l?l=='en':!navigator.languages.some(function(x){return /^zh/i.test(x)}))?'en':'zh-CN';if(w>12&&w<31)document.documentElement.style.setProperty('--write',w+'px');d.set=${JSON.stringify(SETS.map((x) => x.id))}.includes(s)?s:m[t]||'study';d.theme=m[t]?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'paper'})()`
const html = named(await read('index.html'))
  .replace('/*THEME*/', () => early)
  .replace('/*FONTS*/', () => fonts)
  .replace('/*LATIN*/', () => latin)
  .replace('/*CSS*/', () => css.code)
  .replace('/*JS*/', () => named(outputFiles[0].text))
await writeFile(`${name.zh}.html`, html)
if (!process.env.DEBUG) {
  // The website carries the same file, and the same colours.
  await writeFile(`docs/${name.slug}.html`, html)
  const size = (html.length / 1048576).toFixed(1)
  for (const [from, to] of [['index.html', 'docs/index.html'], ['en.html', 'docs/en.html'], ['README.md', 'README.md'], ['README.en.md', 'README.en.md']])
    await writeFile(to, named(await read(`site/${from}`)).replaceAll('{{size}}', size))
  const themes = THEMES.map(({ id, name, dark, colors }) => ({ id, name, en: EN[name], dark, colors: Object.fromEntries(KEYS.map((k, i) => [k, colors[i]])) }))
  await writeFile('docs/themes.js', `const THEMES = ${JSON.stringify(themes)}\n${await read('site-themes.js')}`)
}
console.log(`${name.zh}.html ${(html.length / 1048576).toFixed(1)} MB`)
