/** Small listbox beside the caret: autocomplete and the element picker. Focus never leaves the script. */
export interface PopupItem { label: string; hint?: string; run(how: 'enter' | 'tab' | 'click'): void }
let serial = 0

export class Popup {
  readonly dom = document.createElement('div')
  private list: HTMLElement[] = []
  items: PopupItem[] = []
  /** -1 = nothing chosen yet, so Return keeps its normal meaning. */
  active = -1
  open = false
  constructor(host: HTMLElement, private textbox: () => HTMLElement) {
    this.dom.className = 'gr-pop'
    this.dom.id = `gr-pop-${++serial}`
    this.dom.setAttribute('role', 'listbox')
    this.dom.hidden = true
    this.dom.addEventListener('mousedown', e => e.preventDefault())
    host.append(this.dom)
  }
  show(items: PopupItem[], active: number, at: { left: number; top: number; bottom: number }, label: string) {
    this.items = items
    this.open = true
    this.dom.hidden = false
    this.dom.setAttribute('aria-label', label)
    this.list = items.map((it, i) => {
      const d = document.createElement('div')
      d.className = 'gr-opt'
      d.id = `${this.dom.id}-${i}`
      d.setAttribute('role', 'option')
      const s = document.createElement('span')
      s.textContent = it.label
      d.append(s)
      if (it.hint) { const k = document.createElement('kbd'); k.textContent = it.hint; d.append(k) }
      d.addEventListener('mousemove', () => { if (this.active !== i) this.choose(i, false) })
      d.addEventListener('click', () => it.run('click'))
      return d
    })
    this.dom.replaceChildren(...this.list)
    // Fixed positioning in viewport pixels; flip above the line and slide left to stay on screen.
    const box = this.dom.getBoundingClientRect()
    const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight
    const below = at.bottom + 6 + box.height <= vh - 8 || at.top < vh - at.bottom
    this.dom.style.left = Math.max(8, Math.min(at.left - 10, vw - box.width - 8)) + 'px'
    this.dom.style.top = Math.max(8, below ? Math.min(at.bottom + 6, vh - box.height - 8) : at.top - box.height - 6) + 'px'
    const t = this.textbox()
    t.setAttribute('aria-controls', this.dom.id)
    t.setAttribute('aria-expanded', 'true')
    this.choose(active)
  }
  choose(i: number, scroll = true) {
    this.list[this.active]?.setAttribute('aria-selected', 'false')
    this.active = i
    const el = this.list[i]
    const t = this.textbox()
    if (!el) { t.removeAttribute('aria-activedescendant'); return }
    el.setAttribute('aria-selected', 'true')
    if (scroll) el.scrollIntoView({ block: 'nearest' })
    t.setAttribute('aria-activedescendant', el.id)
  }
  move(d: number) {
    const n = this.items.length
    this.choose(this.active < 0 ? (d > 0 ? 0 : n - 1) : (this.active + d + n) % n)
  }
  close() {
    if (!this.open) return
    this.open = false
    this.items = []
    this.active = -1
    this.dom.hidden = true
    const t = this.textbox()
    for (const a of ['aria-controls', 'aria-expanded', 'aria-activedescendant']) t.removeAttribute(a)
  }
  destroy() { this.close(); this.dom.remove() }
}
