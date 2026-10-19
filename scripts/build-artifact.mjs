// Bundles the artifact build into one HTML file: dist-artifact/training-app.html
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'dist-artifact/assets'
const files = readdirSync(dir)
const read = (ext) => files.filter((f) => f.endsWith(ext)).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n')
// Keep a literal "</script" in the bundle from closing the inline tag early.
const js = read('.js').replace(/<\/script/gi, '<\\/script')
const css = read('.css')
const icon = readFileSync('public/icon.svg', 'utf8')

const html = `<title>Training Tracker</title>
<meta name="theme-color" content="#12203A">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<style>${css}</style>
<div id="root"></div>
<script type="module">${js}</script>
`
writeFileSync('dist-artifact/training-app.html', html)
console.log(`dist-artifact/training-app.html ${(html.length / 1e6).toFixed(2)} MB`)
