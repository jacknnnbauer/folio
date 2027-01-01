const THEMES = [{"id":"paper","name":"纸本","en":"Paper","dark":false,"colors":{"paper":"#F7F6F3","tint":"#ECEAE4","line":"#DEDBD3","ink":"#1A1B1E","soft":"#62666D","accent":"#2F5FD0","on-accent":"#FFFFFF","mark":"#F2D675"}},{"id":"light","name":"冷白","en":"Cool white","dark":false,"colors":{"paper":"#FFFFFF","tint":"#F1F3F5","line":"#DDE0E5","ink":"#15171B","soft":"#626872","accent":"#2F5FD0","on-accent":"#FFFFFF","mark":"#F6DC7C"}},{"id":"xuan","name":"宣纸","en":"Rice paper","dark":false,"colors":{"paper":"#FAF6EC","tint":"#EFE7D6","line":"#D9CDB4","ink":"#23201B","soft":"#6B6253","accent":"#A93226","on-accent":"#FFFFFF","mark":"#E9CB85"}},{"id":"sepia","name":"护眼棕","en":"Sepia","dark":false,"colors":{"paper":"#F8F0DC","tint":"#EDE1C7","line":"#D8C7A3","ink":"#3B2F22","soft":"#6E5C46","accent":"#8A4B1C","on-accent":"#FFFFFF","mark":"#E3C27A"}},{"id":"dark","name":"石墨","en":"Graphite","dark":true,"colors":{"paper":"#1B1D21","tint":"#26292E","line":"#34383F","ink":"#E2E0DA","soft":"#969BA4","accent":"#8AB4F8","on-accent":"#0E1A2E","mark":"#6B5A22"}},{"id":"moss","name":"苔原","en":"Moss","dark":true,"colors":{"paper":"#18231D","tint":"#223029","line":"#30423A","ink":"#DEE6DC","soft":"#8FA093","accent":"#9FD49A","on-accent":"#0F1A10","mark":"#5F5B25"}},{"id":"midnight","name":"午夜蓝","en":"Midnight","dark":true,"colors":{"paper":"#151D31","tint":"#1F2A45","line":"#2E3A58","ink":"#E0E5EE","soft":"#929DB3","accent":"#E3B663","on-accent":"#1A1405","mark":"#5E5230"}}]
// Picking a theme repaints this page and the editor inside it together.
const box = document.querySelector('.themes')
const frame = document.querySelector('iframe')
let chosen = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'paper'
const tell = () => frame.contentWindow.postMessage({ theme: chosen }, '*')
function pick(id) {
  chosen = id
  const { colors, dark } = THEMES.find((t) => t.id === id)
  const root = document.documentElement.style
  root.colorScheme = dark ? 'dark' : 'light'
  for (const [k, v] of Object.entries(colors)) root.setProperty(`--${k}`, v)
  for (const b of box.children) b.setAttribute('aria-pressed', String(b.value === id))
  tell()
}
for (const { id, name, en, colors } of THEMES) {
  const b = Object.assign(document.createElement('button'), { type: 'button', value: id })
  const dot = document.createElement('i')
  dot.style.background = `linear-gradient(135deg, ${colors.paper} 50%, ${colors.accent} 50%)`
  b.append(dot, document.documentElement.lang === 'en' ? en : name)
  b.onclick = () => pick(id)
  box.append(b)
}
frame.addEventListener('load', tell)
pick(chosen)
