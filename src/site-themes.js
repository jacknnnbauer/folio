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
