/** The day: scrolling moves the sun, and at four stops the agent at home writes to the phone. */
import { calm, cells, cellSize, clamp, CORAL, DIM, farHill, glide, GROUND, house, INK, MOON, mix, nearHill, NIGHT, over, PAPER, SLATE, STONE, threshold, wait } from "/sky.js"

// The front page used to hold the guide, so its old links still point here.
if (["#setup", "#mcp", "#commands", "#safety"].includes(location.hash)) location.replace(`/guide${location.hash}`)

const day = document.querySelector("[data-day]")
const find = (name) => day.querySelector(name)
const canvas = find("canvas"), sky = find(".sky"), button = find(".btn"), words = find(".words > div"), title = find("h1"), lede = find(".lede"), ground = find(".ground"), layer = find(".hand"), phone = find(".phone"), clock = find(".clock"), chat = find(".chat")
const stops = [...find(".stops").children], bar = document.querySelector(".bar")
const beats = [...chat.children].map((item) => ({
  minutes: Number(item.dataset.time.slice(0, 2)) * 60 + Number(item.dataset.time.slice(3)),
  message: item.querySelector("p").textContent,
  options: [...item.querySelectorAll("button")].map((button) => ({ label: button.textContent, reply: button.dataset.reply })),
}))
const LAST = beats.length - 1
const narrow = matchMedia("(max-width: 760px)")
/** Too short to hold the scene still while the page scrolls: the stops move the day instead. The same query is in day.css. */
const short = matchMedia("(max-height: 600px) and (orientation: landscape)")

// ---- Where the day is

let aim = 0      // where the scroll says the day is, 0 to 3
let time = 0     // where the drawing is, following it
let chosen = 0   // the stop picked on a short screen
let moving = false
let way = 0      // how far the scroll is through the stops, 0 to 3, before the rests
let held = true  // whether the page was still in the day when it was last drawn

const start = () => day.offsetTop
/** On a phone the words scroll away before the day starts to move. */
const lead = () => (narrow.matches ? Math.max(0, layer.parentElement.offsetTop - 64 - 24) : 0)
/** Measured from the scene, not the window: a phone's address bar changes the window while scrolling. */
const length = () => day.offsetHeight - sky.offsetHeight - lead()
const placeOf = (stop) => start() + lead() + (length() * stop) / LAST
/** Rests at each stop for half of the way, so a message can be read without the sun running off. */
const read = () => {
  if (short.matches) return chosen
  way = clamp((scrollY - start() - lead()) / length()) * LAST
  const from = Math.min(LAST - 1, Math.floor(way))
  const t = clamp((way - from - 0.35) / 0.5)
  return from + t * t * (3 - 2 * t)
}

const follow = () => {
  aim = calm.matches ? Math.round(read()) : read()
  const gap = aim - time
  time = Math.abs(gap) < 0.002 ? aim : time + gap * 0.16
  if (calm.matches) time = aim
  settle()
  paint()
  if (time !== aim) requestAnimationFrame(follow)
  else moving = false
}
const move = () => { if (!moving) { moving = true; requestAnimationFrame(follow) } }

const clockAt = (t) => {
  const i = Math.min(LAST - 1, Math.floor(t))
  const minutes = Math.round(mix(beats[i].minutes, beats[i + 1].minutes, t - i))
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`
}
const tint = document.querySelector('meta[name="theme-color"]')
let night = null
const settle = () => {
  clock.textContent = clockAt(time)
  const dark = time > 2.5
  if (dark !== night) {
    night = dark
    for (const element of [day, bar]) { element.classList.toggle("dark", dark); element.classList.toggle("light", !dark) }
    tint.content = dark ? "#111214" : "#ffffff"
  }
  // The bar is clear over the sky while the scene holds still, and solid once words pass under it.
  // On a phone the stops wait until the phone is in place, or they would cover it.
  ground.toggleAttribute("data-waiting", !short.matches && scrollY < start() + lead() - 40)
  bar.toggleAttribute("data-over", !narrow.matches && scrollY < start() + 8 + (short.matches ? 0 : length()))
  held = scrollY <= (short.matches ? start() + day.offsetHeight - 120 : placeOf(LAST) + 4)
  const near = Math.round(time)
  stops.forEach((stop, i) => stop.setAttribute("aria-current", String(i === near)))
  if (Math.abs(time - near) < 0.05) enter(near)
  else if (at !== null) leave()
}

// ---- What the agent writes

let at = null, visit = 0, lit = 0.35, notes = []
const said = beats.map(() => null)
const bubble = (text, mine) => {
  const p = document.createElement("p")
  p.className = mine ? "bubble mine arrive" : "bubble arrive"
  p.textContent = text
  return p
}
const buzz = () => {
  if (calm.matches) return
  const turn = (x, degrees) => ({ transform: `translateX(${x}px) rotate(${degrees}deg)` })
  phone.animate([turn(0, 0), turn(-3, -0.7), turn(3, 0.7), turn(-2, -0.4), turn(0, 0)], { duration: 260 })
}
/** A note crosses the sky between the house and the phone. */
const carry = async (live, back) => {
  const note = { t: 0, back }
  if (!calm.matches) notes.push(note)
  lit = 1
  const arrived = await over(back ? 520 : 760, (t) => { note.t = t; paint() }, live)
  notes = notes.filter((other) => other !== note)
  lit = back ? 1 : 0.35
  paint()
  return arrived
}
const leave = () => {
  at = null
  visit++
  notes = []
  lit = 0.35
  chat.dataset.leaving = ""
  // What is fading out can't be tapped any more, and the keyboard's place stays in the chat.
  if (chat.contains(document.activeElement) && document.activeElement !== chat) chat.focus({ preventScroll: true })
  for (const old of chat.children) old.inert = true
}
async function enter(stop) {
  if (at === stop) return
  if (at !== null) leave()
  at = stop
  const mine = ++visit, live = () => mine === visit
  const { message, options } = beats[stop]
  await wait(chat.childElementCount ? 120 : 0)
  if (!live()) return
  chat.replaceChildren()
  delete chat.dataset.leaving
  const answer = said[stop]
  if (answer) return chat.append(bubble(message), bubble(answer.label, true), bubble(answer.reply))
  if (!(await carry(live))) return
  buzz()
  const keys = document.createElement("div")
  keys.className = "keys arrive"
  keys.append(...options.map((option) => {
    const button = document.createElement("button")
    button.type = "button"
    button.textContent = option.label
    button.addEventListener("click", (event) => reply(stop, option, keys, event.detail === 0))
    return button
  }))
  chat.append(bubble(message), keys)
}
/** `quietly`: chosen with a keyboard or a screen reader, so the page stays where it is afterwards. */
async function reply(stop, option, keys, quietly) {
  if (at !== stop || said[stop]) return
  const mine = ++visit, live = () => mine === visit
  said[stop] = option
  navigator.vibrate?.(10)
  if (quietly) chat.focus({ preventScroll: true })
  keys.replaceWith(bubble(option.label, true))
  touched = false
  if (!(await carry(live, true))) return
  await wait(420)
  if (!live() || !(await carry(live))) return
  buzz()
  chat.append(bubble(option.reply))
  // The day goes on by itself, unless the visitor has done something since.
  await wait(2300)
  if (live() && !quietly && !touched && !calm.matches && stop < LAST) go(stop + 1)
}
let touched = false
for (const event of ["wheel", "touchstart", "keydown", "pointerdown"]) addEventListener(event, () => { touched = true }, { passive: true })

const go = (stop) => {
  if (short.matches) { chosen = stop; return move() }
  scrollTo({ top: placeOf(stop), behavior: calm.matches ? "instant" : "smooth" })
}
stops.forEach((stop, i) => stop.addEventListener("click", () => go(i)))

// ---- The sky

const along = (values) => { const i = Math.min(LAST - 1, Math.floor(time)); return mix(values[i], values[i + 1], time - i) }
const paint = cells(canvas, cellSize, (pixels, columns, rows, size) => {
  const box = canvas.getBoundingClientRect(), hand = phone.getBoundingClientRect(), text = words.getBoundingClientRect(), line = lede.getBoundingClientRect()
  const small = narrow.matches, left = (hand.left - box.left) / size, home = small ? Math.round(columns * 0.12) : Math.round((button.getBoundingClientRect().right - box.left) / size) + 15
  const right = (line.right - box.left) / size + 5, above = (title.getBoundingClientRect().top - box.top) / size - 2, bottom = (text.bottom - box.top) / size + 1
  // The glow starts under the words, so nothing sits behind them.
  const from = small ? 0.39 * rows : Math.max(0.39 * rows, (line.bottom - box.top) / size + 2)
  // The sun keeps to the free strip of sky: beside the phone, or between the words and the phone.
  const lane = small ? left / 2 : (right + left) / 2, reach = Math.min(1, columns * size / 1200), top = 64 / size
  const sunX = along(small ? [lane, lane, lane, lane] : [lane, lane, Math.min(lane + 12 * reach, left - 4), lane])
  const sunY = along([small ? Math.max(0.61 * rows, Math.min(0.72 * rows, bottom + 28 / size)) : Math.max(0.61 * rows, from + 24 / size), top + (small ? 46 : 20 + 44 * reach) / size, 0.665 * rows, rows])
  const sun = along([30, 22, 46, 46]) * (small ? 0.85 : 0.8 + 0.4 * reach) / size, halo = along([2.1, 1.45, 2.1, 2.1])
  const glow = along([0.62, 0.08, 1.05, 0.3]), dusk = along([0, 0, 0, 1])
  const moonY = along([1.2 * rows, 1.2 * rows, rows, top + (small ? 46 : 14 + 50 * reach) / size]), moon = 23 / size
  const put = (x, y, colour) => { if (x >= 0 && x < columns && y >= 0 && y < rows) pixels[y * columns + x] = colour }

  for (let x = 0; x < columns; x++) {
    const near = nearHill(x / columns) * rows, far = farHill(x / columns) * rows
    for (let y = 0; y < rows; y++) {
      const v = y / rows, on = threshold(x, y)
      // Night falls from the top, cell by cell.
      const dark = dusk > 0 && dusk * 1.5 - v * 0.5 > on
      let colour = dark ? NIGHT : PAPER
      if (y > near) colour = dusk > on ? GROUND : INK
      else if (y > far) { if ((dark ? 0.75 : 0.45) > on) colour = dark ? SLATE : STONE }
      else {
        const distance = Math.hypot(x - sunX, y - sunY), low = clamp((y - from) / (0.84 * rows - from))
        const shade = glow * low * low * 0.8 + (dark ? 0 : 0.55 * Math.exp(-((distance / (sun * halo)) ** 2)))
        const quiet = x < right && y > above && y < bottom
        if ((distance < sun || shade > on) && !quiet) colour = CORAL
        else if (dark && v < 0.6 && !quiet) { const star = Math.sin(x * 127.1 + y * 311.7) * 43758.5; if (star - Math.floor(star) > 0.9955) colour = MOON }
        if (Math.hypot(x - lane, y - moonY) < moon && Math.hypot(x - lane + moon * 0.55, y - moonY - moon * 0.25) > moon * 0.95) colour = MOON
      }
      pixels[y * columns + x] = colour
    }
  }
  const floor = Math.round(nearHill(home / columns) * rows) + 1
  house(put, home, floor, dusk > 0.5 ? GROUND : INK, dusk > 0.5 ? SLATE : DIM, lit)

  const fromY = floor - 18, toX = left - 1, toY = (hand.top - box.top + hand.height * (small ? 0.35 : 0.6)) / size
  const bendX = mix(home, toX, 0.5), bendY = Math.min(fromY, toY) - rows * (small ? 0.04 : 0.13)
  for (const note of notes) for (let tail = 0; tail < 15; tail++) {
    const way = glide(note.t) * 1.25 - tail * 0.017
    if (way < 0 || way > 1 || (tail > 4 && tail % 2 === 0)) continue
    const t = note.back ? 1 - way : way, a = (1 - t) ** 2, b = 2 * t * (1 - t), c = t * t
    const x = Math.round(a * home + b * bendX + c * toX), y = Math.round(a * fromY + b * bendY + c * toY)
    if (tail > 4) put(x, y, dusk > 0.5 ? MOON : INK)
    else for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(x + i, y + j, CORAL)
  }
})

chat.replaceChildren()
time = calm.matches ? Math.round(read()) : read()
addEventListener("scroll", move, { passive: true })
// Turning a phone or resizing a window keeps the hour, whatever that does to the page's length.
// A new height alone changes nothing: a phone's address bar does that all the time.
let width = innerWidth, wasShort = short.matches
addEventListener("resize", () => {
  if (innerWidth !== width || short.matches !== wasShort) {
    if (wasShort) way = chosen
    if (held && (scrollY > 0 || way > 0)) {
      if (short.matches) chosen = Math.round(wasShort ? chosen : time)
      if (short.matches !== wasShort || (way > 0 && !short.matches)) scrollTo({ top: short.matches ? start() : placeOf(way), behavior: "instant" })
    } else if (short.matches && !wasShort) chosen = held ? 0 : LAST
    width = innerWidth
    wasShort = short.matches
  }
  move()
})
document.fonts.ready.then(move)
move()
