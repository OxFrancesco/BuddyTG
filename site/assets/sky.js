/** Square cells on a canvas, shaded with an 8 x 8 ordered dither. Shared by every drawing on the front page. */
export const calm = matchMedia("(prefers-reduced-motion: reduce)")
export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value))
export const mix = (a, b, t) => a + (b - a) * t
/** Fast in the middle, still at both ends: for things that cross the screen. */
export const glide = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
/** Quick to start, slow to land. */
export const land = (t) => 1 - (1 - t) ** 4

// The same matrix as bayer() in art.blood, as thresholds from 0 to 1.
const BAYER = Float32Array.from({ length: 64 }, (_, i) => {
  const x = i & 7, y = i >> 3, mixed = x ^ y
  let value = 0
  for (let bit = 0; bit < 3; bit++) value = value * 4 + ((mixed >> bit) & 1) * 2 + ((y >> bit) & 1)
  return (value + 0.5) / 64
})
export const threshold = (x, y) => BAYER[(y & 7) * 8 + (x & 7)]

const ink = (hex) => {
  const n = parseInt(hex.slice(1), 16)
  return ((255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16)) >>> 0
}
/** TTheme's colours, as pixels. */
export const PAPER = ink("#ffffff"), INK = ink("#1d1c1a"), CORAL = ink("#e8654f"), NIGHT = ink("#111214"), GROUND = ink("#090a0b")
export const MOON = ink("#eeeff1"), SLATE = ink("#313238"), STONE = ink("#c9c5bc"), DIM = ink("#5f5e59")

/** Calls draw(pixels, columns, rows, size) after a resize and whenever the returned function is called: once a frame at most, and only while the canvas is near the screen. */
export function cells(canvas, size, draw) {
  const context = canvas.getContext("2d")
  let image, pixels, cell = 1, asked = false, near = true, late = false
  const now = () => {
    draw(pixels, image.width, image.height, cell)
    context.putImageData(image, 0, 0)
  }
  const ask = () => {
    if (!near) { late = true; return }
    if (asked) return
    asked = true
    requestAnimationFrame(() => {
      asked = false
      if (image) now()
    })
  }
  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    cell = size(width)
    canvas.width = Math.ceil(width / cell)
    canvas.height = Math.ceil(height / cell)
    image = context.createImageData(canvas.width, canvas.height)
    pixels = new Uint32Array(image.data.buffer)
    // Resizing clears the canvas, so draw before the browser shows it.
    now()
  }).observe(canvas)
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting
    if (near && late) { late = false; ask() }
  }, { rootMargin: "120px" }).observe(canvas)
  return ask
}
export const cellSize = (width) => (width < 1000 ? 4 : width < 1800 ? 5 : 7)

/** The two hills, as a share of the height, at a share of the width. */
export const nearHill = (u) => 0.8 + 0.022 * Math.sin(u * 5.2 + 0.6) + 0.012 * Math.sin(u * 13)
export const farHill = (u) => 0.725 + 0.035 * Math.sin(u * 4 + 2.4) + 0.012 * Math.sin(u * 17)

/** The house the agent works in, standing on (x, y). `lit` from 0 to 1 is how bright its window is. */
export function house(put, x, y, wall, dark, lit) {
  for (let row = 0; row < 9; row++) for (let i = -7; i <= 7; i++) put(x + i, y - row, wall)
  for (let row = 0; row < 7; row++) for (let half = Math.floor(9 - row * 1.4), i = -half; i <= half; i++) put(x + i, y - 9 - row, wall)
  for (let row = 14; row < 18; row++) for (const i of [4, 5]) put(x + i, y - row, wall)
  for (let row = 4; row < 8; row++) for (const i of [-2, -1, 1, 2]) put(x + i, y - row, lit > threshold(i + 2, row * 3) ? CORAL : dark)
}

/** Runs step(0 to 1) every frame for `ms`. Resolves false when `live()` stops being true. */
export const over = (ms, step, live = () => true) =>
  new Promise((done) => {
    if (calm.matches) { step(1); return done(live()) }
    const start = performance.now()
    const frame = (now) => {
      if (!live()) return done(false)
      const t = clamp((now - start) / ms)
      step(t)
      if (t < 1) requestAnimationFrame(frame)
      else done(true)
    }
    requestAnimationFrame(frame)
  })
export const wait = (ms) => new Promise((done) => setTimeout(done, ms))
