/** Copy buttons, the coding agent picker and the demo. Everything on the page reads without it. */

const announce = document.querySelector("[data-announce]")
for (const button of document.querySelectorAll("[data-copy]")) {
  const resting = [...button.childNodes]
  let timer
  button.addEventListener("click", async () => {
    const code = document.getElementById(button.dataset.copy)
    let word = "Copied"
    try {
      await navigator.clipboard.writeText(code.textContent)
    } catch {
      // No clipboard access: select the command so the person can copy it.
      getSelection().selectAllChildren(code)
      word = "Selected"
    }
    clearTimeout(timer)
    button.dataset.copied = ""
    button.replaceChildren(word)
    // An icon button keeps its label, so say the result where screen readers listen.
    announce.textContent = ""
    requestAnimationFrame(() => { announce.textContent = word })
    timer = setTimeout(() => {
      delete button.dataset.copied
      button.replaceChildren(...resting)
    }, 1600)
  })
}

const list = document.querySelector('[role="tablist"]')
const tabs = [...list.children]
const select = (tab, focus) => {
  for (const other of tabs) {
    other.setAttribute("aria-selected", String(other === tab))
    other.tabIndex = other === tab ? 0 : -1
  }
  document.getElementById("client-command").setAttribute("aria-labelledby", tab.id)
  document.getElementById("setup-client").textContent = tab.dataset.command
  if (focus) tab.focus()
}
list.addEventListener("click", (event) => {
  const tab = event.target.closest('[role="tab"]')
  if (tab) select(tab, false)
})
list.addEventListener("keydown", (event) => {
  const at = tabs.indexOf(document.activeElement)
  const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key]
  if (next === undefined) return
  event.preventDefault()
  select(tabs[(next + tabs.length) % tabs.length], true)
})

const demo = document.querySelector("[data-demo]")
const part = (name) => demo.querySelector(`[data-${name}]`)
const keys = part("keys")
const choices = [...keys.children]
const show = (element, on, ...classes) => {
  element.hidden = !on
  element.classList.toggle("arrive", on)
  if (classes.length) element.classList.toggle(classes[0], on)
}
keys.addEventListener("click", (event) => {
  const choice = event.target.closest("[data-answer]")
  if (!choice) return
  const answer = document.createElement("p")
  answer.className = "bubble mine arrive"
  answer.textContent = choice.textContent
  keys.dataset.answered = ""
  keys.replaceChildren(answer)
  part("hint").hidden = true
  part("waiting").hidden = true
  show(demo.querySelector(`[data-after="${choice.dataset.answer}"]`), true, "late")
  show(part("again"), true, "late")
  part("again").focus({ preventScroll: true })
})
part("again").addEventListener("click", () => {
  delete keys.dataset.answered
  keys.replaceChildren(...choices)
  for (const after of demo.querySelectorAll("[data-after]")) show(after, false, "late")
  show(part("again"), false, "late")
  part("hint").hidden = false
  part("waiting").hidden = false
  choices[0].focus({ preventScroll: true })
})
