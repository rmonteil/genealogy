// Vérifie que rien ne bouge autour d'une personne quand la souris passe dessus ou qu'on appuie.
//
// Mesuré dans WebKitGTK, le moteur de l'application Linux : Chromium ne montre pas ce défaut. Une animation
// d'opacité, de position ou de filtre dans un dessin agrandi y fait redessiner, décalé, tout ce qui l'entoure.
// La page construite (dist/) est servie avec un petit arbre inventé et un cœur Rust simulé.
//
//   sudo apt-get install webkit2gtk-driver xvfb xdotool imagemagick
//   npm run build && npm run verifier:survol        (une minute environ)
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const DIST = resolve(process.argv[2] ?? 'dist')
const [WIDTH, HEIGHT] = [1440, 900]
/** les transitions sont ralenties pour être photographiées en plein milieu */
const SLOW = 500
/** personnes survolées par écran, au plus */
const TARGETS = 6
/** écart de couleur (sur 255) qui compte, et nombre de points tolérés */
const LEVEL = 16
const TOLERATED = 20

const TREE = 'essai'
const SCREENS = [
  { name: 'Arbre à 100 %', path: '', zoom: 0 },
  { name: 'Arbre réduit', path: '', zoom: -2 },
  { name: 'Arbre agrandi', path: '', zoom: 1 },
  { name: 'Arbre, lieux, métiers, frères et sœurs, affichage « Très grand »', path: '', zoom: -1, prefs: { 'tree.places': '1', 'tree.trades': '1', 'tree.siblings': '1', 'text.size': '3' } },
  { name: 'Arbre par durées de vie', path: '', zoom: -1, prefs: { 'tree.arrangement': 'vies' } },
  { name: 'Lignées, éventail', path: '/lignees', zoom: -2 },
  { name: 'Lignées, sablier', path: '/lignees?v=sablier', zoom: -2 },
  { name: 'Liste Sosa', path: '/lignees?v=sosa', zoom: 0 },
]

// ---------- arbre inventé : quatre générations et un frère ----------
const person = (n, sex, birth) => ({
  id: `p${n}`, tree_id: TREE, first_names: `Prénom ${n}`, last_name: 'EXEMPLE', birth_name: '', sex, birth_date: String(birth), birth_place: 'Ville (Département)',
  death_date: '', death_place: '', is_deceased: birth < 1920, occupation: 'Métier', notes: '', photo_document_id: null, wikipedia_url: '',
})
const persons = [...Array(15).keys()].map((i) => person(i + 1, i % 2 ? 'M' : 'F', 1980 - 30 * Math.floor(Math.log2(i + 1))))
persons.push(person(16, 'M', 1983))
const parentLinks = []
for (let n = 1; n <= 7; n++) for (const p of [2 * n, 2 * n + 1]) parentLinks.push({ tree_id: TREE, parent_id: `p${p}`, child_id: `p${n}` })
for (const p of [2, 3]) parentLinks.push({ tree_id: TREE, parent_id: `p${p}`, child_id: 'p16' })
const unions = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `u${n}`, tree_id: TREE, person1_id: `p${2 * n}`, person2_id: `p${2 * n + 1}`, kind: 'mariage', date: '', place: '', ended: false }))
const tree = { id: TREE, name: 'Essai', root_person_id: 'p1', created_at: '2026-01-01T00:00:00Z' }
const answers = {
  load_tree: { tree, persons, parentLinks, unions, documents: [], documentPersons: [], highlights: [] },
  list_trees: [{ ...tree, person_count: persons.length }],
  load_workspace: { finds: [], hypotheses: [], candidates: [], dismissals: [] },
  load_sources: { sources: [], citations: [] },
  list_places: [],
  list_research: [],
  list_history: [],
  personal_note: '',
}
const fakeCore = `let n = 0
const answers = ${JSON.stringify(answers)}
window.__TAURI_INTERNALS__ = {
  metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
  transformCallback: () => ++n,
  unregisterCallback() {},
  convertFileSrc: (p) => p,
  invoke: async (cmd) => structuredClone(answers[cmd] ?? null),
}`

// ---------- page servie ----------
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json' }
if (!existsSync(join(DIST, 'index.html'))) throw new Error(`${DIST} est vide : lancer d'abord « npm run build »`)
const server = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x')
  const file = join(DIST, normalize(pathname))
  if (extname(pathname) && existsSync(file)) return res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
  res.end(readFileSync(join(DIST, 'index.html'), 'utf8').replace('<head>', () => `<head><script>${fakeCore}</script>`))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const site = `http://127.0.0.1:${server.address().port}`

// ---------- écran virtuel et navigateur ----------
const browser = globSync('/usr/lib/*/webkit2gtk-4.1/MiniBrowser')[0]
if (!browser) throw new Error('MiniBrowser introuvable : installer webkit2gtk-driver')
const children = []
const start = (cmd, args, options) => {
  const child = spawn(cmd, args, options)
  children.push(child)
  return child
}
const xvfb = start('Xvfb', ['-displayfd', '3', '-screen', '0', `${WIDTH}x${HEIGHT}x24`], { stdio: ['ignore', 'ignore', 'ignore', 'pipe'] })
const display = await new Promise((done, fail) => {
  xvfb.on('error', fail)
  xvfb.on('exit', () => fail(new Error('Xvfb ne démarre pas')))
  xvfb.stdio[3].once('data', (d) => done(`:${String(d).trim()}`))
})
const env = { ...process.env, DISPLAY: display, GDK_BACKEND: 'x11' }
const DRIVER = 4400 + (process.pid % 500)
start('WebKitWebDriver', [`--port=${DRIVER}`], { env, stdio: 'ignore' }).on('error', () => {})

async function driver(method, path, body) {
  const r = await fetch(`http://127.0.0.1:${DRIVER}${path}`, { method, body: body && JSON.stringify(body), signal: AbortSignal.timeout(30_000) })
  const { value } = await r.json()
  if (!r.ok) throw new Error(value?.message ?? `WebDriver : ${r.status}`)
  return value
}
const xdotool = (...args) => execFileSync('xdotool', args.map(String), { env, stdio: ['ignore', 'pipe', 'ignore'] })
/** ce que l'écran montre vraiment ; la capture de WebDriver redessine la page et cacherait le défaut */
const photo = () => execFileSync('import', ['-window', 'root', '-depth', '8', 'rgb:-'], { env, maxBuffer: WIDTH * HEIGHT * 4 })

/** L'écran au repos : la carte quittée finit de s'éclaircir, plus ou moins vite selon la machine. */
async function still() {
  let last = photo()
  for (let i = 0; i < 40; i++) {
    await sleep(150)
    const next = photo()
    if (next.equals(last)) return next
    last = next
  }
  throw new Error("L'écran n'arrête pas de changer alors que la souris est loin")
}

/**
 * Nombre de points, et leur zone, qui ont changé hors du rectangle (la carte survolée a le droit de changer, avec son
 * ombre) et des barres de défilement. Un point compte s'il diffère de l'écran au repos avant ET après : la carte
 * quittée juste avant peut finir de s'éclaircir en retard sur une machine lente.
 */
function changedOutside(rests, shot, [x, y, w, h], bars) {
  let changed = 0
  const zone = [WIDTH, HEIGHT, 0, 0]
  const differs = (rest, i) => Math.abs(rest[i] - shot[i]) > LEVEL || Math.abs(rest[i + 1] - shot[i + 1]) > LEVEL || Math.abs(rest[i + 2] - shot[i + 2]) > LEVEL
  for (let py = 0; py < HEIGHT; py++) {
    for (let px = 0; px < WIDTH; px++) {
      if (px > x - 10 && px < x + w + 10 && py > y - 10 && py < y + h + 10) continue
      const i = 3 * (py * WIDTH + px)
      if (!differs(rests[0], i) || !differs(rests[1], i)) continue
      if (bars.some(([bx, by, bw, bh]) => px >= bx && px < bx + bw && py >= by && py < by + bh)) continue
      changed++
      zone[0] = Math.min(zone[0], px)
      zone[1] = Math.min(zone[1], py)
      zone[2] = Math.max(zone[2], px)
      zone[3] = Math.max(zone[3], py)
    }
  }
  return { changed, zone }
}

const FIND = `return [...document.querySelectorAll('#contenu [data-person]')].map((e) => {
  const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2
  const at = x > 0 && y > 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y)
  return { x, y, box: [r.x, r.y, r.width, r.height], ok: !!at && e.contains(at) }
}).filter((t) => t.ok)`
// les barres de défilement s'affichent et s'effacent quand la souris bouge, par-dessus la page : leurs bandes ne comptent pas
const BARS = `const bars = [[innerWidth - 16, 0, 16, innerHeight]]
for (const e of document.querySelectorAll('*')) {
  const r = e.getBoundingClientRect(), { overflowX, overflowY } = getComputedStyle(e)
  if (/auto|scroll/.test(overflowY) && e.scrollHeight > e.clientHeight) bars.push([r.right - 16, r.top, 16, r.height])
  if (/auto|scroll/.test(overflowX) && e.scrollWidth > e.clientWidth) bars.push([r.left, r.bottom - 16, r.width, 16])
}
return bars`
// sans infobulles : elles apparaissent au survol, par-dessus la page, sans rien déplacer
const PREPARE = `const s = document.createElement('style')
s.textContent = ':root { --md-dur-short: ${SLOW}ms !important }'
document.head.append(s)
for (const e of document.querySelectorAll('[title]')) e.removeAttribute('title')
for (const e of document.querySelectorAll('svg title')) e.remove()`

/** Les personnes visibles, une fois le dessin arrêté : à l'ouverture, il glisse vers la personne au centre, tard sur une machine lente. */
async function settled(js) {
  let last = ''
  let same = 0
  for (let i = 0; i < 60; i++) {
    const found = await js(FIND)
    const now = JSON.stringify(found)
    same = found.length && now === last ? same + 1 : 0
    if (same === 4) return found
    last = now
    await sleep(200)
  }
  throw new Error("Le dessin n'arrête pas de bouger après l'ouverture de l'écran")
}

let failures = 0
let session
try {
  for (let tries = 0; ; tries++) {
    try {
      await driver('GET', '/status')
      break
    } catch (e) {
      if (tries > 40) throw e
      await sleep(250)
    }
  }
  const options = { binary: browser, args: ['--automation', '--full-screen'] }
  session = `/session/${(await driver('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': options } } })).sessionId}`
  const js = (script, ...args) => driver('POST', `${session}/execute/sync`, { script, args })
  const go = (path) => driver('POST', `${session}/url`, { url: site + path })
  const away = () => xdotool('mousemove', WIDTH - 1, 1)

  await go('/')
  for (const id of String(xdotool('search', '--onlyvisible', '--name', '.*')).trim().split('\n')) {
    try {
      xdotool('windowsize', id, WIDTH, HEIGHT, 'windowmove', id, 0, 0)
    } catch {
      // une fenêtre interne qui a déjà disparu
    }
  }
  await sleep(500)
  const [w, h] = await js('return [innerWidth, innerHeight]')
  if (w !== WIDTH || h !== HEIGHT) throw new Error(`La page fait ${w} × ${h} au lieu de tout l'écran : les mesures seraient fausses`)

  for (const screen of SCREENS) {
    await js('localStorage.clear(); for (const [k, v] of Object.entries(arguments[0])) localStorage.setItem(k, v)', screen.prefs ?? {})
    await go(`/arbre/${TREE}${screen.path}`)
    for (let i = 0; i < 40 && !(await js(FIND)).length; i++) await sleep(100)
    for (let i = 0; i < Math.abs(screen.zoom); i++) {
      await js(`dispatchEvent(new KeyboardEvent('keydown', { key: arguments[0], ctrlKey: true, bubbles: true }))`, screen.zoom > 0 ? '+' : '-')
      await sleep(100)
    }
    await js(PREPARE)
    away()
    await sleep(SLOW + 400)
    const found = await settled(js)
    const targets = found.filter((_, i) => i % Math.ceil(found.length / TARGETS) === 0)
    if (targets.length < 3) throw new Error(`${screen.name} : ${targets.length} personne visible, l'écran ne s'est pas affiché`)

    const bars = await js(BARS)
    const moved = []
    const rest = async () => {
      away()
      await sleep(SLOW)
      return still()
    }
    let before = await rest()
    for (const [i, { x, y, box }] of targets.entries()) {
      const hover = () => xdotool('mousemove', Math.round(x), Math.round(y))
      const shots = []
      hover()
      await sleep(SLOW / 2)
      shots.push(['pendant le survol', photo()])
      await sleep(SLOW / 2 + 200)
      shots.push(['après le survol', photo()])
      const after = await rest()
      if (i === targets.length - 1) {
        hover()
        await sleep(SLOW + 200)
        xdotool('mousedown', 1)
        await sleep(150)
        shots.push(["pendant l'appui", photo()])
        xdotool('mouseup', 1)
      }
      for (const [when, shot] of shots) {
        const { changed, zone } = changedOutside([before, after], shot, box, bars)
        if (changed > TOLERATED) moved.push(`personne ${i + 1}, ${when} : ${changed} points, de (${zone[0]}, ${zone[1]}) à (${zone[2]}, ${zone[3]})`)
      }
      before = after
    }
    if (moved.length) failures++
    console.log(`${moved.length ? '✗' : '✓'} ${screen.name} (${targets.length} personnes)${moved.map((m) => `\n    ${m}`).join('')}`)
  }
} finally {
  if (session) await driver('DELETE', session).catch(() => {})
  for (const c of children.reverse()) c.kill()
  server.close()
}
if (failures) {
  console.error(`\nDes éléments bougent autour de la personne sur ${failures} écran(s). Voir « Rien ne bouge au survol » dans docs/DESIGN.md.`)
  process.exitCode = 1
}
