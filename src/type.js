// Which fonts go together. The idea and the pairings come from Lens (src/theme/type.ts, MIT):
// every theme brings its own set, and one set can be fixed for all of them.
const HEI = '"PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "HarmonyOS Sans SC", "Noto Sans SC", "Noto Sans CJK SC"'
const SONG = '"Han Marks", "Han Song", "Songti SC", "Noto Serif SC", "Noto Serif CJK SC", "SimSun"'
const KAI = '"Han Marks", "Han Kai", "Kaiti SC", "KaiTi", "Han Song"'
const sans = (latin) => `"${latin}", ${HEI}, system-ui, sans-serif`
const song = (latin) => `"${latin}", ${SONG}, serif`
const kai = (latin) => `"${latin}", ${KAI}, serif`

export const SETS = [
  { id: 'study', name: '书斋', head: song('Newsreader'), weight: 700, body: sans('Instrument Sans'), bold: sans('Instrument Sans'), em: kai('Newsreader') },
  { id: 'longread', name: '长读', head: song('Literata'), weight: 700, body: song('Literata'), bold: song('Literata'), em: kai('Newsreader') },
  // Kai has one weight, so bold text in it is set in bold Song.
  { id: 'letter', name: '笺纸', head: kai('Newsreader'), weight: 400, body: kai('Newsreader'), bold: song('Newsreader'), em: song('Newsreader') },
  { id: 'plate', name: '铜版', head: song('Playfair'), weight: 700, body: `"Newsreader", ${HEI}, serif`, bold: `"Newsreader", ${HEI}, serif`, em: kai('Newsreader') },
  { id: 'today', name: '今日', head: sans('Geist'), weight: 600, body: sans('Instrument Sans'), bold: sans('Instrument Sans'), em: kai('Newsreader') },
]
const OF_THEME = { paper: 'study', light: 'today', xuan: 'letter', sepia: 'longread', dark: 'today', moss: 'longread', midnight: 'plate' }

const find = (id) => SETS.find((s) => s.id === id)
/** The set for a theme. Following the system always means the daytime set: at night only the colours change. */
export const setOfTheme = (theme) => OF_THEME[theme] ?? 'study'
export const isSet = (id) => !!find(id)

export const typeVars = (id) => {
  const s = find(id) ?? SETS[0]
  return `--head: ${s.head}; --head-weight: ${s.weight}; --body: ${s.body}; --bold: ${s.bold}; --em: ${s.em};`
}
export const allTypeCss = () => `:root { ${typeVars('study')} }\n${SETS.map((s) => `[data-set="${s.id}"] { ${typeVars(s.id)} }`).join('\n')}\n`

const ours = (stack) => stack.split(',').map((f) => f.trim().replace(/"/g, '')).filter((f) => /^(Han |Newsreader|Literata|Playfair|Geist|Instrument)/.test(f))

/** Waits for a set's fonts, briefly, so text does not blink out when they change. */
export const ready = (id) => {
  const s = find(id) ?? SETS[0]
  const all = [[s.weight, s.head], [400, s.body]].flatMap(([w, stack]) => ours(stack).map((f) => document.fonts.load(`${w} 20px "${f}"`, 'a字').catch(() => [])))
  return Promise.race([Promise.all(all), new Promise((ok) => setTimeout(ok, 700))])
}

/** Names of the built-in fonts a document needs in this set. */
export const familiesFor = (id, hasEmphasis) => {
  const s = find(id) ?? SETS[0]
  return new Set([s.head, s.body, s.bold, ...(hasEmphasis ? [s.em] : [])].flatMap(ours))
}
