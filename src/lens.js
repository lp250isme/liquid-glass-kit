// The engine behind <GlassTabBar>: a spring-driven glass lens that slides between the items of a bar and can be dragged.
// No dependency, no framework; from StageMix (web/public/glass.js). Press: the lens goes to that item. Held: the host gets
// data-glass-held and styles.css grows the bar like UIKit's (measured on an iPhone 18 Pro and an iPhone Duo). Drag: the lens
// follows the finger 1:1; the item under its middle is picked on release.

const REDUCE_Q = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const reducedMotion = () => !!REDUCE_Q?.matches

/** One integration step of a damped harmonic spring (pure function, unit-tested). */
export function stepSpring(s, target, dt, stiffness = 680, damping = 42) {
  const h = Math.min(dt, 0.032)
  const a = (target - s.v) * stiffness - s.vel * damping
  s.vel += a * h
  s.v += s.vel * h
  const settled = Math.abs(target - s.v) < 0.12 && Math.abs(s.vel) < 0.12
  if (settled) { s.v = target; s.vel = 0 }
  return settled
}

/** Soft rubber-band resistance past [min, max]. */
export function rubberBand(x, min, max, limit = 18) {
  if (x < min) { const d = min - x; return min - (limit * d) / (d + limit) }
  if (x > max) { const d = x - max; return max + (limit * d) / (d + limit) }
  return x
}

const attached = new WeakMap()

/**
 * Attach a spring-animated, draggable Liquid Glass lens to a tab bar (either axis) or segmented control.
 * Returns { sync(instant?: boolean), destroy() }.
 */
export function attachGlassLens(host, {
  itemSelector = 'a, button',
  activeSelector = '[aria-current="page"], [aria-pressed="true"], [aria-selected="true"]',
  swellW = 0.08,
  swellH = 0.18,
  grows = true,  // held, the bar itself grows (styles.css data-glass-held)
} = {}) {
  if (!host) return null
  if (attached.has(host)) return attached.get(host)

  const lens = document.createElement('span')
  lens.className = 'lg-lens'
  lens.setAttribute('aria-hidden', 'true')
  host.insertBefore(lens, host.firstChild)
  host.dataset.glassReady = '1'

  const sx = { v: 0, vel: 0 }
  const sw = { v: 0, vel: 0 }
  const ss = { v: 0, vel: 0 } // swell 0..1
  let targetX = 0, targetW = 0, targetSwell = 0
  let hasPlaced = false, visible = false, raf = 0, lastT = 0
  let dragging = false, dragMoved = false, suppressClick = false
  let pointerId = null, startX = 0, pos = 0, off = 0, pressed = null, hoverItem = null, holdTimer = 0, growTimer = 0

  const items = () => [...host.querySelectorAll(itemSelector)].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0)
  const active = () => host.querySelector(activeSelector)

  // A bar standing on end (.lg-tabbar--vertical): everything below runs along its length, x and w included.
  const upright = () => host.offsetHeight > host.offsetWidth
  const along = (e) => (upright() ? e.clientY : e.clientX)

  const own = (x, w, k) => ({ x: x / (k || 1), w: w / (k || 1) })
  const measure = (el) => {
    const hr = host.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    // Along the bar, in its own pixels: the app may scale it, and nothing measures again after.
    return upright() ? own(r.top - hr.top, r.height, hr.height / host.offsetHeight) : own(r.left - hr.left, r.width, hr.width / host.offsetWidth)
  }

  const paint = () => {
    if (!visible || sw.v <= 1) { lens.style.opacity = '0'; return }
    const s = Math.max(0, Math.min(1.2, ss.v))
    const up = upright(), at = `${sx.v.toFixed(2)}px`, long = (1 + swellW * s).toFixed(4), wide = (1 + swellH * s).toFixed(4)
    lens.style.opacity = '1'
    lens.style.width = up ? '' : `${sw.v.toFixed(2)}px`
    lens.style.height = up ? `${sw.v.toFixed(2)}px` : ''
    lens.style.transform = up ? `translate3d(0, ${at}, 0) scale(${wide}, ${long})` : `translate3d(${at}, 0, 0) scale(${long}, ${wide})`
    const traveling = s > 0.15 || dragging
    host.toggleAttribute('data-glass-traveling', traveling)
  }

  const tick = (now) => {
    raf = 0
    const dt = lastT ? (now - lastT) / 1000 : 1 / 60
    lastT = now
    const dxDone = stepSpring(sx, targetX, dt, dragging ? 920 : 680, dragging ? 48 : 42)
    const dwDone = stepSpring(sw, targetW, dt, 680, 42)
    // While moving fast, keep the lens slightly swelled into clear glass; settle back once near target.
    const speed = Math.abs(sx.vel)
    const wantSwell = dragging ? 1 : (speed > 70 ? Math.min(1, speed / 460) : targetSwell)
    const dsDone = stepSpring(ss, wantSwell, dt, 560, 36)
    paint()
    if (!dxDone || !dwDone || !dsDone || dragging) {
      raf = requestAnimationFrame(tick)
    } else {
      lastT = 0
      host.removeAttribute('data-glass-moving')
      host.removeAttribute('data-glass-traveling')
    }
  }

  const kick = () => {
    if (!raf) { lastT = 0; raf = requestAnimationFrame(tick) }
  }

  const sync = (instant = false) => {
    if (dragging) return
    const el = active()
    if (!el || host.offsetWidth === 0) {
      visible = false
      paint()
      return
    }
    const m = measure(el)
    if (m.w <= 0) { if (hasPlaced) host.setAttribute('data-glass-moving', ''); return }  // just opening: glide to it once it has a width
    visible = true
    targetX = m.x
    targetW = m.w
    targetSwell = 0
    if (instant || !hasPlaced || reducedMotion()) {
      sx.v = targetX; sx.vel = 0
      sw.v = targetW; sw.vel = 0
      ss.v = 0; ss.vel = 0
      hasPlaced = true
      host.removeAttribute('data-glass-moving')
      host.removeAttribute('data-glass-traveling')
      paint()
    } else {
      hasPlaced = true
      host.setAttribute('data-glass-moving', '')
      // Slight swell impulse when starting a glide.
      if (Math.abs(targetX - sx.v) > 4) ss.vel = Math.max(ss.vel, 7.5)
      kick()
    }
  }

  const itemAt = (pos) => {
    const list = items()
    if (!list.length) return null
    let best = list[0], bestDist = Infinity
    for (const el of list) {
      const r = el.getBoundingClientRect(), [from, to] = upright() ? [r.top, r.bottom] : [r.left, r.right]
      if (pos >= from && pos <= to) return el
      const d = Math.min(Math.abs(pos - from), Math.abs(pos - to))
      if (d < bestDist) { bestDist = d; best = el }
    }
    return best
  }

  const hover = (el) => {
    if (hoverItem === el) return
    clearHover()
    hoverItem = el
    el.setAttribute('data-glass-hover', '')
  }
  const clearHover = () => {
    if (hoverItem) { hoverItem.removeAttribute('data-glass-hover'); hoverItem = null }
  }

  const onDown = (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || reducedMotion()) return
    const list = items()
    if (list.length < 2) return
    const hit = e.target.closest?.(itemSelector)
    if (!hit || !host.contains(hit)) return
    pointerId = e.pointerId
    startX = pos = along(e)
    dragMoved = false
    pressed = hit
    const cur = active()
    if (!hasPlaced && cur) sync(true)
    clearTimeout(holdTimer)
    clearTimeout(growTimer)
    holdTimer = setTimeout(() => {
      if (pointerId !== e.pointerId) return
      dragging = true
      aim()
    }, 85)
    // The bar grows a little later than its lens moves, as UIKit's does: a tap never grows it.
    if (grows) growTimer = setTimeout(() => { if (dragging) host.setAttribute('data-glass-held', '') }, 230)
  }

  const centre = (el) => { const r = el.getBoundingClientRect(); return upright() ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2 }

  // Put the lens on the pressed item; once the finger moves, as far from the finger as that item was. The item under the
  // lens's middle is the chosen one, not the one under the finger: a bar that grows moves its items.
  const aim = () => {
    const list = items()
    if (!list.length) return
    const over = dragMoved ? itemAt(pos + off) : pressed
    const m = measure(over)
    targetW = m.w
    if (dragMoved) {
      const hr = host.getBoundingClientRect(), up = upright()
      const k = (up ? hr.height / host.offsetHeight : hr.width / host.offsetWidth) || 1
      const first = measure(list[0]), last = measure(list[list.length - 1])
      targetX = rubberBand((pos + off - (up ? hr.top : hr.left)) / k - m.w / 2, first.x, Math.max(first.x, last.x + last.w - m.w))
    } else targetX = m.x
    targetSwell = 1
    visible = true
    hover(over)
    host.setAttribute('data-glass-moving', '')
    kick()
  }

  const onMove = (e) => {
    if (pointerId !== e.pointerId) return
    pos = along(e)
    if (!dragMoved && Math.abs(pos - startX) > 6) {
      off = centre(pressed) - pos
      dragMoved = true
      dragging = true
      clearTimeout(holdTimer)
      try { host.setPointerCapture(e.pointerId) } catch {}
    }
    if (dragging) aim()
  }

  const onUp = (e) => {
    if (pointerId !== e.pointerId) return
    clearTimeout(holdTimer)
    clearTimeout(growTimer)
    // Grown, the item under the finger may be the next one: the browser's own click would go there.
    const ours = dragMoved || host.hasAttribute('data-glass-held')
    const chosen = e.type === 'pointercancel' ? null : hoverItem
    host.removeAttribute('data-glass-held')
    pointerId = null
    dragging = false
    dragMoved = false
    clearHover()
    targetSwell = 0
    try { host.releasePointerCapture(e.pointerId) } catch {}
    if (ours && chosen) {
      suppressClick = true
      setTimeout(() => { suppressClick = false }, 80)
      if (chosen !== active()) {
        chosen.click()
      } else {
        sync(false)
      }
    } else {
      sync(false)
    }
  }

  const onClickCapture = (e) => {
    if (suppressClick && e.isTrusted) { e.preventDefault(); e.stopPropagation(); suppressClick = false }  // the browser's, not our own click()
  }

  host.addEventListener('pointerdown', onDown)
  host.addEventListener('pointermove', onMove)
  host.addEventListener('pointerup', onUp)
  host.addEventListener('pointercancel', onUp)
  host.addEventListener('click', onClickCapture, true)

  // An item that grows or shrinks inside a bar of the same size (現在這團, turning the phone) tells no observer: measure when it is done.
  const onSized = (e) => { if (!dragging && /^(flex-grow|max-|width|margin)/.test(e.propertyName)) sync(false) }
  host.addEventListener('transitionend', onSized)

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (dragging) aim(); else sync(!host.hasAttribute('data-glass-moving')) }) : null
  ro?.observe(host)

  const mo = typeof MutationObserver === 'function' ? new MutationObserver(() => { if (!dragging) sync(false) }) : null
  mo?.observe(host, { attributes: true, subtree: true, attributeFilter: ['aria-current', 'aria-pressed', 'aria-selected'] })

  // Initial placement after layout.
  requestAnimationFrame(() => sync(true))

  const api = {
    sync,
    destroy() {
      cancelAnimationFrame(raf)
      clearTimeout(holdTimer)
      clearTimeout(growTimer)
      ro?.disconnect()
      mo?.disconnect()
      host.removeEventListener('pointerdown', onDown)
      host.removeEventListener('pointermove', onMove)
      host.removeEventListener('pointerup', onUp)
      host.removeEventListener('pointercancel', onUp)
      host.removeEventListener('click', onClickCapture, true)
      host.removeEventListener('transitionend', onSized)
      lens.remove()
      delete host.dataset.glassReady
      attached.delete(host)
    },
  }
  attached.set(host, api)
  return api
}
