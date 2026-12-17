// The engine behind <GlassTabBar>: a spring-driven glass lens that slides between the items of a bar and can be dragged.
// No dependency, no framework; from StageMix (web/public/glass.js). Press: the lens goes to that item. Held: --lg-k
// runs from 0 to 1 on the host and styles.css grows the bar like UIKit's (measured on an iPhone 18 Pro and an iPhone Duo). Drag: the lens
// follows the finger 1:1; the item under its middle is picked on release.

const REDUCE_Q = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null
const reducedMotion = () => !!REDUCE_Q?.matches

/** One integration step of a damped harmonic spring (pure function, unit-tested). */
export function stepSpring(s, target, dt, stiffness = 680, damping = 42, near = 0.12) {
  const h = Math.min(dt, 0.032)
  const a = (target - s.v) * stiffness - s.vel * damping
  s.vel += a * h
  s.v += s.vel * h
  const settled = Math.abs(target - s.v) < near && Math.abs(s.vel) < Math.max(near, 0.12)
  if (settled) { s.v = target; s.vel = 0 }
  return settled
}

/** Soft rubber-band resistance past [min, max]. */
export function rubberBand(x, min, max, limit = 18) {
  if (x < min) { const d = min - x; return min - (limit * d) / (d + limit) }
  if (x > max) { const d = x - max; return max + (limit * d) / (d + limit) }
  return x
}

/** An SVG path for everything but a rounded box: what a layer keeps when the lens takes its place. The
 *  outside runs the other way round, which makes the hole. */
export function holePath(x, y, w, h, radius) {
  const r = Math.min(radius, w / 2, h / 2), f = (n) => +n.toFixed(2), a = (dx, dy) => `a${f(r)} ${f(r)} 0 0 1 ${f(dx)} ${f(dy)}`
  return `M-999-999V2999H2999V-999ZM${f(x + r)} ${f(y)}h${f(w - 2 * r)}${a(r, r)}v${f(h - 2 * r)}${a(-r, r)}h${f(2 * r - w)}${a(-r, -r)}v${f(2 * r - h)}${a(r, -r)}z`
}

/**
 * A copy of `root` that follows it: every attribute, text and child change is repeated on the copy, so transitions run in both
 * at once. Nothing in it can be pressed, focused or read out.
 */
function mirrorOf(root) {
  const twins = new WeakMap()
  const clone = (node) => {
    const twin = node.cloneNode(false)
    if (twin.removeAttribute) { twin.removeAttribute('id'); if (twin.tagName === 'A') twin.removeAttribute('href') }
    twins.set(node, twin)
    for (const kid of node.childNodes) twin.append(clone(kid))
    return twin
  }
  const el = clone(root)
  const mo = new MutationObserver((list) => {
    for (const { type, target, attributeName: name } of list) {
      const twin = twins.get(target)
      if (!twin || (target === root && type === 'attributes')) continue  // its own clip-path is the lens's doing
      if (type === 'childList') {  // what stays is not touched: put back in, a running title would start over
        const want = [...target.childNodes].map((kid) => twins.get(kid) ?? clone(kid))
        for (const kid of [...twin.childNodes]) if (!want.includes(kid)) kid.remove()
        want.forEach((kid, i) => { if (twin.childNodes[i] !== kid) twin.insertBefore(kid, twin.childNodes[i] ?? null) })
      }
      else if (type === 'characterData') twin.data = target.data
      else if (name === 'id' || name === 'href') continue
      else if (target.hasAttribute(name)) twin.setAttribute(name, target.getAttribute(name))
      else twin.removeAttribute(name)
    }
  })
  mo.observe(root, { subtree: true, childList: true, characterData: true, attributes: true })
  return { el, stop: () => mo.disconnect() }
}

// How far the lens swells past its item along the bar and across it, flat and on end, and how much it magnifies: UIKit's own
// bar, measured on an iPhone 18 Pro (77 x 54 pt to 97.5 x 74) and a Duo (44 x 58 to 89 x 85).
const FLAT = { rest: 0, along: 8, across: 9.5 }, TALL = { rest: 2, along: 12.5, across: 10.5 }, ZOOM = 0.16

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
  grows = true,  // held, the bar itself grows (styles.css --lg-k)
} = {}) {
  if (!host) return null
  if (attached.has(host)) return attached.get(host)

  const lens = document.createElement('span')
  lens.className = 'lg-lens'
  lens.setAttribute('aria-hidden', 'true')
  host.insertBefore(lens, host.firstChild)
  // With its items in one layer, the lens is a window: inside it a copy of them, lit (styles.css) and magnified; the layer itself
  // has a hole there. An item half under the lens is half lit, as in UIKit.
  const layer = host.querySelector(':scope > [data-glass-items]')
  const root = layer ?? host
  const mirror = layer && mirrorOf(layer)
  if (mirror) {
    mirror.el.removeAttribute('data-glass-items')
    mirror.el.classList.add('lg-mirror')
    mirror.el.inert = true
    lens.append(mirror.el)
  }
  host.dataset.glassReady = '1'

  const sx = { v: 0, vel: 0 }
  const sw = { v: 0, vel: 0 }
  const ss = { v: 0, vel: 0 } // swell 0..1
  const sk = { v: 0, vel: 0 } // the bar's own growth 0..1
  let held = false
  let targetX = 0, targetW = 0, targetSwell = 0
  let hasPlaced = false, visible = false, raf = 0, lastT = 0
  let dragging = false, dragMoved = false, suppressClick = false
  let pointerId = null, startX = 0, pos = 0, off = 0, pressed = null, hoverItem = null, holdTimer = 0, growTimer = 0

  const items = () => [...root.querySelectorAll(itemSelector)].filter((el) => el.offsetParent !== null || el.getClientRects().length > 0)
  const active = () => root.querySelector(activeSelector)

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

  const paintWindow = () => {
    const up = upright(), g = up ? TALL : FLAT, s = Math.max(0, Math.min(1.15, ss.v))
    const fast = Math.min(0.12, Math.abs(sx.vel) / 8000) * s  // it stretches the way it runs
    const bar = up ? host.offsetWidth : host.offsetHeight
    const len = (sw.v + 2 * (g.rest + g.along * s)) * (1 + fast), wide = (bar - 8 + 2 * g.across * s) * (1 - fast / 2)
    const mid = sx.v + sw.v / 2
    const [x, y, w, h] = up ? [(bar - wide) / 2, mid - len / 2, wide, len] : [mid - len / 2, (bar - wide) / 2, len, wide]
    const radius = Math.min(w / 2, h / 2, up ? 26 + 12 * s : 999)
    lens.style.cssText = `opacity:1;left:0;top:0;right:auto;bottom:auto;width:${w.toFixed(2)}px;height:${h.toFixed(2)}px;border-radius:${radius.toFixed(2)}px;transform:translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0);--lg-s:${Math.min(1, s).toFixed(3)}`
    const rx = layer.offsetLeft, ry = layer.offsetTop
    mirror.el.style.cssText = `position:absolute;left:0;top:0;margin:0;width:${layer.offsetWidth}px;height:${layer.offsetHeight}px;transform-origin:${(x + w / 2 - rx).toFixed(2)}px ${(y + h / 2 - ry).toFixed(2)}px;transform:translate(${(rx - x).toFixed(2)}px,${(ry - y).toFixed(2)}px) scale(${(1 + ZOOM * s).toFixed(4)})`
    layer.style.clipPath = `path("${holePath(x - rx, y - ry, w, h, radius)}")`
  }

  const paint = () => {
    if (!visible || sw.v <= 1) { lens.style.opacity = '0'; if (layer) layer.style.clipPath = ''; return }
    if (mirror) { paintWindow(); return }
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
    // One spring moves every size of the bar (--lg-k), and the lens is measured against the result in the same frame.
    const dkDone = stepSpring(sk, held ? 1 : 0, dt, 620, 38, 0.002)
    if (grows) {
      host.style.setProperty('--lg-k', sk.v.toFixed(4))
      if (!dkDone) { if (dragging) retarget(); else { const el = active(), m = el && measure(el); if (m?.w > 0) { targetX = m.x; targetW = m.w } } }
    }
    const dxDone = stepSpring(sx, targetX, dt, dragging ? 920 : 680, dragging ? 48 : 42)
    const dwDone = stepSpring(sw, targetW, dt, 680, 42)
    // While moving fast, keep the lens slightly swelled into clear glass; settle back once near target.
    const speed = Math.abs(sx.vel)
    const wantSwell = dragging ? 1 : (speed > 70 ? Math.min(1, speed / 460) : targetSwell)
    const dsDone = stepSpring(ss, wantSwell, dt, 560, 36, mirror ? 0.004 : 0.12)
    paint()
    if (!dxDone || !dwDone || !dsDone || !dkDone || dragging) {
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

  // A press on the lens is for the item that shows in it.
  const through = (e) => {
    if (!mirror || e.target !== lens) return null
    const at = (r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
    return items().find((el) => at(el.getBoundingClientRect())) ?? null
  }

  const onDown = (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || reducedMotion()) return
    const list = items()
    if (list.length < 2) return
    const hit = through(e) ?? e.target.closest?.(itemSelector)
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
    if (grows) growTimer = setTimeout(() => { if (dragging) { held = true; kick() } }, 230)
  }

  const centre = (el) => { const r = el.getBoundingClientRect(); return upright() ? (r.top + r.bottom) / 2 : (r.left + r.right) / 2 }

  // Put the lens on the pressed item; once the finger moves, as far from the finger as that item was. The item under the
  // lens's middle is the chosen one, not the one under the finger: a bar that grows moves its items.
  const aim = () => { retarget(); kick() }
  const retarget = () => {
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
    const ours = dragMoved || held
    const chosen = e.type === 'pointercancel' ? null : hoverItem
    held = false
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
    if (suppressClick && e.isTrusted) { e.preventDefault(); e.stopPropagation(); suppressClick = false; return }  // the browser's, not our own click()
    through(e)?.click()
  }

  host.addEventListener('pointerdown', onDown)
  host.addEventListener('pointermove', onMove)
  host.addEventListener('pointerup', onUp)
  host.addEventListener('pointercancel', onUp)
  host.addEventListener('click', onClickCapture, true)

  // An item that grows or shrinks inside a bar of the same size (現在這團, turning the phone) tells no observer: measure when it is done.
  const onSized = (e) => { if (!dragging && /^(flex-grow|max-|width|margin)/.test(e.propertyName)) sync(false) }
  host.addEventListener('transitionend', onSized)

  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (dragging) aim(); else if (sk.v === (held ? 1 : 0)) sync(!host.hasAttribute('data-glass-moving')) }) : null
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
      mirror?.stop()
      if (layer) layer.style.clipPath = ''
      host.style.removeProperty('--lg-k')
      lens.remove()
      delete host.dataset.glassReady
      attached.delete(host)
    },
  }
  attached.set(host, api)
  return api
}
