// mod-transcript / hooks/diagram.ts: a mermaid block as a Moonlight browser page, and the commands that open it.

const MERMAID = 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs'

const MOONLIGHT = {
  background: '#0D0E17',
  primaryColor: '#1C2033',
  primaryTextColor: '#EEEEFA',
  primaryBorderColor: '#7386D0',
  secondaryColor: '#252A42',
  tertiaryColor: '#141726',
  lineColor: '#9BA3C4',
  textColor: '#EEEEFA',
  noteBkgColor: '#252A42',
  noteTextColor: '#EEEEFA',
  noteBorderColor: '#8A9BE0',
  fontFamily: 'ui-monospace, "JetBrains Mono", monospace',
}

const ICONS = {
  zoomOut: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M19 13H5v-2h14v2z"/></svg>',
  fit: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M3 5v4h2V5h4V3H5c-1.1 0-2 .9-2 2zm2 10H3v4c0 1.1.9 2 2 2h4v-2H5v-4zm14 4h-4v2h4c1.1 0 2-.9 2-2v-4h-2v4zm0-16h-4v2h4v4h2V5c0-1.1-.9-2-2-2z"/></svg>',
  zoomIn: '<svg viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z"/></svg>',
}

const STYLE = `
html,body{margin:0;height:100%;overflow:hidden;background:${MOONLIGHT.background};color:${MOONLIGHT.textColor};font-family:${MOONLIGHT.fontFamily}}
#stage{position:fixed;inset:0;cursor:grab;touch-action:none;user-select:none}
#stage.is-dragging{cursor:grabbing}
#canvas{position:absolute;top:0;left:0}
#canvas svg{display:block;background:transparent}
#error{margin:32px;white-space:pre-wrap;color:#ca5f71}
.toolbar{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);display:inline-flex;gap:8px;padding:6px;border:1px solid #252A42;border-radius:999px;background:#141726}
.toolbar button{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border:1px solid transparent;border-radius:50%;background:#141726;color:#7E86A4;cursor:pointer;transition:color .15s ease,background .15s ease,scale .15s ease}
.toolbar button:hover{background:#252A42;color:#A2B0EA}
.toolbar button:focus-visible{outline:none;color:#EEEEFA;border-color:#7386D0}
.toolbar button:active{scale:.96}
`

// Plain strings only: this runs in the browser, and a template literal here would collide with the outer one.
const SCRIPT = `
const MIN_SCALE = 0.2, MAX_SCALE = 8, PADDING = 48
const stage = document.getElementById('stage'), canvas = document.getElementById('canvas')
const view = { x: 0, y: 0, scale: 1 }, base = { width: 0, height: 0 }
const pointers = new Map()
let pinchStart = null

function apply() {
  const svg = canvas.querySelector('svg')
  if (svg) { svg.setAttribute('width', base.width * view.scale); svg.setAttribute('height', base.height * view.scale) }
  canvas.style.transform = 'translate(' + view.x + 'px, ' + view.y + 'px)'
}
function zoomAt(cx, cy, factor) {
  const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor)), ratio = next / view.scale
  view.x = cx - (cx - view.x) * ratio; view.y = cy - (cy - view.y) * ratio; view.scale = next
  apply()
}
const zoomCenter = factor => zoomAt(innerWidth / 2, innerHeight / 2, factor)
// The page is the whole viewer, so fit fills the window instead of keeping a small diagram small.
function fit() {
  if (!base.width) return
  view.scale = Math.min((innerWidth - PADDING * 2) / base.width, (innerHeight - PADDING * 2 - 56) / base.height, MAX_SCALE)
  view.x = (innerWidth - base.width * view.scale) / 2
  view.y = (innerHeight - 56 - base.height * view.scale) / 2
  apply()
}

stage.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)) }, { passive: false })
stage.addEventListener('pointerdown', e => {
  stage.setPointerCapture(e.pointerId)
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinchStart = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale } }
  stage.classList.add('is-dragging')
})
stage.addEventListener('pointermove', e => {
  const prev = pointers.get(e.pointerId)
  if (!prev) return
  const curr = { x: e.clientX, y: e.clientY }
  pointers.set(e.pointerId, curr)
  if (pointers.size === 2 && pinchStart) {
    const [a, b] = [...pointers.values()]
    zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, pinchStart.scale * (Math.hypot(a.x - b.x, a.y - b.y) / pinchStart.dist) / view.scale)
    return
  }
  view.x += curr.x - prev.x; view.y += curr.y - prev.y
  apply()
})
const release = e => { pointers.delete(e.pointerId); if (pointers.size < 2) pinchStart = null; if (!pointers.size) stage.classList.remove('is-dragging') }
stage.addEventListener('pointerup', release)
stage.addEventListener('pointercancel', release)
stage.addEventListener('dblclick', fit)
document.getElementById('zoomOut').addEventListener('click', () => zoomCenter(0.8))
document.getElementById('fit').addEventListener('click', fit)
document.getElementById('zoomIn').addEventListener('click', () => zoomCenter(1.25))
addEventListener('keydown', e => {
  if (e.key === '+' || e.key === '=') zoomCenter(1.25)
  if (e.key === '-') zoomCenter(0.8)
  if (e.key === '0') fit()
})
addEventListener('resize', fit)

try {
  const { svg } = await mermaid.render('diagram', document.getElementById('source').textContent)
  canvas.innerHTML = svg
  const el = canvas.querySelector('svg')
  // Mermaid sizes the svg to its container; only the viewBox carries the intrinsic size.
  const box = el.viewBox.baseVal
  base.width = (box && box.width) || el.getBoundingClientRect().width
  base.height = (box && box.height) || el.getBoundingClientRect().height
  el.style.maxWidth = 'none'
  fit()
} catch (error) {
  document.getElementById('error').textContent = error.message || String(error)
}
`

const escape = (code: string) => code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const button = (id: keyof typeof ICONS, label: string) => `<button type="button" id="${id}" title="${label}" aria-label="${label}">${ICONS[id]}</button>`

export const isMermaid = (lang: string) => /^mermaid$/i.test(lang)

export function diagramPage(code: string) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Diagram</title>
<style>${STYLE}</style>
</head><body>
<pre id="source" hidden>${escape(code)}</pre>
<div id="stage"><div id="canvas"></div><pre id="error"></pre></div>
<div class="toolbar">${button('zoomOut', 'Zoom out (-)')}${button('fit', 'Fit to window (0)')}${button('zoomIn', 'Zoom in (+)')}</div>
<script type="module">
import mermaid from '${MERMAID}'
mermaid.initialize({ startOnLoad: false, theme: 'base', themeVariables: ${JSON.stringify(MOONLIGHT)} })
${SCRIPT}
</script>
</body></html>
`
}

// Opera GX, then Chrome, where installed; then the system's default browser.
export const openCommands = (file: string, isWindows: boolean): string[][] =>
  isWindows ? [['cmd', '/c', 'start', '""', file]] : [['open', '-a', 'Opera GX', file], ['open', '-a', 'Google Chrome', file], ['open', file], ['xdg-open', file]]
