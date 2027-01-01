// Colours from Lens (github.com/jacknnnbauer/lens, src/theme/tokens.css, MIT).
// [id, name, dark, paper, tint, line, ink, soft, accent, on-accent, mark]
const TABLE = [
  ['paper', '纸本', 0, '#F7F6F3', '#ECEAE4', '#DEDBD3', '#1A1B1E', '#62666D', '#2F5FD0', '#FFFFFF', '#F2D675'],
  ['light', '冷白', 0, '#FFFFFF', '#F1F3F5', '#DDE0E5', '#15171B', '#626872', '#2F5FD0', '#FFFFFF', '#F6DC7C'],
  ['xuan', '宣纸', 0, '#FAF6EC', '#EFE7D6', '#D9CDB4', '#23201B', '#6B6253', '#A93226', '#FFFFFF', '#E9CB85'],
  ['sepia', '护眼棕', 0, '#F8F0DC', '#EDE1C7', '#D8C7A3', '#3B2F22', '#6E5C46', '#8A4B1C', '#FFFFFF', '#E3C27A'],
  ['dark', '石墨', 1, '#1B1D21', '#26292E', '#34383F', '#E2E0DA', '#969BA4', '#8AB4F8', '#0E1A2E', '#6B5A22'],
  ['moss', '苔原', 1, '#18231D', '#223029', '#30423A', '#DEE6DC', '#8FA093', '#9FD49A', '#0F1A10', '#5F5B25'],
  ['midnight', '午夜蓝', 1, '#151D31', '#1F2A45', '#2E3A58', '#E0E5EE', '#929DB3', '#E3B663', '#1A1405', '#5E5230'],
]
export const KEYS = ['paper', 'tint', 'line', 'ink', 'soft', 'accent', 'on-accent', 'mark']

export const THEMES = TABLE.map(([id, name, dark, ...colors]) => ({ id, name, dark: !!dark, colors }))

export const themeVars = (id) => {
  const t = THEMES.find((x) => x.id === id) ?? THEMES[0]
  return `color-scheme: ${t.dark ? 'dark' : 'light'}; ${KEYS.map((k, i) => `--${k}: ${t.colors[i]};`).join(' ')}`
}

/** Every theme as a rule, usable on the page or on any element inside it. */
export const allThemesCss = () =>
  `:root { ${themeVars('paper')} }\n${THEMES.map((t) => `[data-theme="${t.id}"] { ${themeVars(t.id)} }`).join('\n')}\n`
