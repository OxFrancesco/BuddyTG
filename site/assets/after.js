/** After the day: four small drawings of what the agent does, and the next sunrise. */
import { calm, cells, cellSize, clamp, CORAL, farHill, glide, GROUND, house, land, MOON, mix, nearHill, over, SLATE, threshold } from "/sky.js"

/** Each scene draws itself at t, from 0 to 1, around the middle of its canvas. */
const scenes = {
  // A question arrives, and one of its two buttons gets tapped.
  ask({ box }, t) {
    const rise = Math.round((1 - land(clamp(t / 0.3))) * 5), show = clamp(t / 0.2)
    box(-17, -12 + rise, 34, 13, SLATE, show)
    for (const [x, y, w] of [[-13, -8, 25], [-13, -4, 17]]) box(x, y + rise, w, 2, MOON, show)
    const keys = clamp((t - 0.25) / 0.15), press = clamp((t - 0.6) / 0.08) - clamp((t - 0.72) / 0.1), picked = clamp((t - 0.66) / 0.2)
    box(-17, 3, 16, 7, SLATE, keys)
    box(1 + press, 3 + press, 16 - press * 2, 7 - press * 2, SLATE, keys)
    box(1 + press, 3 + press, 16 - press * 2, 7 - press * 2, CORAL, picked)
  },
  // A light runs down the chat and stops on the one message that matches.
  find({ box }, t) {
    const light = mix(-18, 24, glide(clamp(t / 0.9)))
    ;[[-17, 22], [-5, 22], [-17, 28], [-17, 17], [3, 14]].forEach(([x, w], i) => {
      const y = -13 + i * 6, near = clamp(1 - Math.abs(y + 1.5 - light) / 5)
      box(x, y, w, 4, SLATE, 1)
      box(x, y, w, 4, MOON, near)
      if (i === 3) box(x, y, w, 4, CORAL, clamp((t - 0.62) / 0.15))
    })
  },
  // A message drops onto the pile, and the pile gives a little.
  save({ box }, t) {
    const fall = clamp(t / 0.55), drop = Math.round(mix(-20, 1, fall * fall)), give = fall === 1 ? Math.round(Math.sin(clamp((t - 0.55) / 0.2) * Math.PI) * 1.4) : 0
    ;[[-11, 24], [-13, 24], [-12, 24]].forEach(([x, w], i) => box(x, 5 + i * 4 + (i < 2 ? give : 0), w, 3, SLATE, 1))
    box(-12, drop + give, 24, 3, CORAL, 1)
    for (const x of [-18, 16]) box(x, -2, 2, 19, MOON, 1)
    box(-18, 17, 36, 2, MOON, 1)
  },
  // The work ends, the phone hears about it, and the window goes dark.
  done({ box, put }, t) {
    house(put, -13, 12, MOON, SLATE, 1 - clamp((t - 0.62) / 0.15))
    box(8, -10, 14, 23, MOON, 1)
    box(10, -8, 10, 19, GROUND, 1)
    box(10, -8, 10, 19, CORAL, clamp((t - 0.55) / 0.15))
    for (let tail = 0; tail < 9; tail++) {
      const u = glide(clamp((t - 0.1) / 0.45)) * 1.3 - tail * 0.03
      if (u > 0 && u < 1 && t < 0.6) box(Math.round(mix(-10, 9, u)), Math.round(mix(-6, -4, u) - Math.sin(u * Math.PI) * 8), tail < 3 ? 2 : 1, tail < 3 ? 2 : 1, CORAL, tail % 2 ? 0 : 1)
    }
  },
}
for (const canvas of document.querySelectorAll("[data-scene]")) {
  let t = calm.matches ? 1 : 0, run = 0
  const paint = cells(canvas, () => 4, (pixels, columns, rows) => {
    pixels.fill(0)
    const midX = Math.round(columns / 2), midY = Math.round(rows / 2)
    const put = (x, y, colour) => { x += midX; y += midY; if (x >= 0 && x < columns && y >= 0 && y < rows) pixels[y * columns + x] = colour }
    const box = (x, y, w, h, colour, density) => {
      const x0 = Math.round(x), y0 = Math.round(y), x1 = Math.round(x + w), y1 = Math.round(y + h)
      for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) if (density > threshold(i & 7, j & 7)) put(i, j, colour)
    }
    scenes[canvas.dataset.scene]({ box, put }, t)
  })
  const play = () => { const mine = ++run; over(1800, (at) => { t = at; paint() }, () => mine === run) }
  new IntersectionObserver(([entry], observer) => {
    if (!entry.isIntersecting) return
    observer.disconnect()
    play()
    if (matchMedia("(hover: hover) and (pointer: fine)").matches) canvas.parentElement.addEventListener("pointerenter", () => { if (t === 1) play() })
  }, { threshold: 0.7 }).observe(canvas)
}

// The next morning: the sun comes up as the page ends.
const morning = document.querySelector("[data-morning]"), sky = morning.querySelector("canvas"), text = morning.querySelector(".words")
const rise = cells(sky, cellSize, (pixels, columns, rows, size) => {
  const box = sky.getBoundingClientRect(), up = calm.matches ? 1 : land(clamp((innerHeight - box.top - box.height * 0.45) / (box.height * 0.55)))
  const sun = (columns * size < 760 ? 46 : 76) / size, sunX = columns * 0.62, sunY = mix(farHill(0.62) * rows + sun * 1.3, farHill(0.62) * rows - sun * 0.35, up)
  const from = (text.offsetTop + text.offsetHeight) / size + 2, home = Math.round(columns * (columns * size < 760 ? 0.14 : 0.17))
  for (let x = 0; x < columns; x++) {
    const near = nearHill(x / columns) * rows, far = farHill(x / columns) * rows
    for (let y = 0; y < rows; y++) {
      const on = threshold(x, y)
      let colour = GROUND
      if (y <= near) {
        if (y > far) colour = 0.6 > on ? SLATE : GROUND
        else {
          const distance = Math.hypot(x - sunX, y - sunY), low = clamp((y - from) / (far - from))
          if (distance < sun || (y > from && (0.2 + 0.6 * up) * low * low + 0.6 * up * low * Math.exp(-((distance / (sun * 2.4)) ** 2)) > on)) colour = CORAL
        }
      }
      pixels[y * columns + x] = colour
    }
  }
  const put = (x, y, colour) => { if (x >= 0 && x < columns && y >= 0 && y < rows) pixels[y * columns + x] = colour }
  house(put, home, Math.round(nearHill(home / columns) * rows) + 1, GROUND, SLATE, up)
})
addEventListener("scroll", rise, { passive: true })
