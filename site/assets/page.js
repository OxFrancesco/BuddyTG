/** Copy buttons and the guide's coding agent picker. Everything on the pages reads without it. */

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
    // Keeps its width, so nothing beside it moves.
    button.style.minWidth = `${button.offsetWidth}px`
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
if (list) picker(list)

function picker(list) {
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
}
