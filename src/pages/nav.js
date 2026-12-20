// Shared keyboard navigation for the big-button pages.
// Elements with [data-nav] are navigable; [data-autofocus] gets initial focus.
// [data-nav-zone="side"] (a sidebar) is its own column: Up/Down stay inside a zone, Left/Right cross over.

import { STEP_MS, linearPos, allowStep, pickIndex, scrollTargetFor } from '../lib/scroll.js';

const HOME_PAGE = 'home.html';

export function goHome() {
  location.href = HOME_PAGE;
}

function isTyping(el) {
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

export function navItems() {
  return [...document.querySelectorAll('[data-nav]')].filter((el) => {
    if (el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
}

export function focusFirst() {
  const list = navItems();
  const el = list.find((x) => x.hasAttribute('data-autofocus')) || list[0];
  if (el) el.focus();
  return el;
}

// ---------- constant-speed scrolling (fixed ~300 ms, linear; no acceleration) ----------
let raf = 0;
export function animateScrollTo(y, ms = STEP_MS) {
  cancelAnimationFrame(raf);
  const from = window.scrollY;
  const to = Math.max(0, Math.min(y, document.documentElement.scrollHeight - window.innerHeight));
  if (Math.abs(to - from) < 1) return;
  const t0 = performance.now();
  const frame = (now) => {
    const t = now - t0;
    window.scrollTo({ top: linearPos(from, to, t, ms), behavior: 'instant' });
    if (t < ms) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
}

// ---------- free scrolling (the news reader): a tap moves a little, holding scrolls smoothly ----------
// For reading long text: «next paragraph» jumps skip the rest of a paragraph taller than the screen.
const TAP_MS = 200;
const HOLD_DELAY = 300; // ms of holding before the smooth glide starts
const HOLD_SPEED = 420; // px per second
let holdTimer = 0;
let holdRaf = 0;
let holdDir = 0;

/** A tap: about a quarter of the window (a few lines of the big reader text). */
export function scrollTap(dir) {
  animateScrollTo(window.scrollY + dir * Math.max(120, Math.round(window.innerHeight * 0.25)), TAP_MS);
}

/** Press: one tap now, then (while still held) a constant-speed glide until stopHold(). */
export function startHold(dir) {
  stopHold();
  holdDir = dir;
  scrollTap(dir);
  holdTimer = setTimeout(() => {
    cancelAnimationFrame(raf);
    let last = performance.now();
    const frame = (now) => {
      window.scrollBy({ top: (dir * HOLD_SPEED * (now - last)) / 1000, behavior: 'instant' });
      last = now;
      holdRaf = requestAnimationFrame(frame);
    };
    holdRaf = requestAnimationFrame(frame);
  }, HOLD_DELAY);
}

export function stopHold() {
  clearTimeout(holdTimer);
  cancelAnimationFrame(holdRaf);
  holdTimer = 0;
  holdRaf = 0;
  holdDir = 0;
}

window.addEventListener('blur', stopHold);
document.addEventListener('visibilitychange', stopHold);

const margin = (el, prop, min) => Math.max(min, parseFloat(getComputedStyle(el)[prop]) || 0);
/** Scrolls so `el` is fully visible (respects CSS scroll-margin, e.g. under a sticky bar). */
export function scrollItemIntoView(el, block = 'nearest') {
  const r = el.getBoundingClientRect();
  let y = scrollTargetFor({
    top: r.top, bottom: r.bottom, viewport: window.innerHeight, scrollY: window.scrollY,
    marginTop: margin(el, 'scrollMarginTop', 28), marginBottom: margin(el, 'scrollMarginBottom', 28), block,
  });
  if (y != null && y < window.scrollY && y < 160) y = 0; // going up near the top: show the heading too
  if (y != null) animateScrollTo(y);
}
/** Focus without the browser's jump, then scroll at constant speed. */
export function focusItem(el, block = 'nearest') {
  el.focus({ preventScroll: true });
  scrollItemIntoView(el, block);
}

let lastStep = 0;
const stepOk = (e) => {
  const now = performance.now();
  if (!allowStep(e.repeat, now, lastStep)) return false; // held key: one item per ~300 ms
  lastStep = now;
  return true;
};

const zoneOf = (el) => (el.closest('[data-nav-zone="side"]') ? 'side' : 'main');

function center(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function move(key, all, cur) {
  const here = all[cur];
  const zone = zoneOf(here);
  const side = all.filter((x) => zoneOf(x) === 'side');
  const c0 = center(here);
  if (side.length && key === 'ArrowLeft' && zone === 'main') {
    // first item of its row -> jump to the sidebar button level with it
    const r0 = here.getBoundingClientRect();
    const hasLeft = all.some((x) => x !== here && zoneOf(x) === 'main' && Math.abs(center(x).y - c0.y) < r0.height / 2 && center(x).x < c0.x);
    if (!hasLeft) return side.reduce((a, b) => (Math.abs(center(b).y - c0.y) < Math.abs(center(a).y - c0.y) ? b : a));
  }
  if (side.length && key === 'ArrowRight' && zone === 'side') {
    const main = all.filter((x) => zoneOf(x) === 'main' && x.getBoundingClientRect().bottom > 0);
    if (main.length) return main.reduce((a, b) => (b.getBoundingClientRect().top < a.getBoundingClientRect().top ? b : a));
  }
  const list = all.filter((x) => zoneOf(x) === zone);
  const i = list.indexOf(here);
  const n = list.length;
  if (key === 'ArrowRight') return list[(i + 1) % n];
  if (key === 'ArrowLeft') return list[(i - 1 + n) % n];
  const down = key === 'ArrowDown';
  cur = i;
  const c = center(list[cur]);
  let best = null;
  let bestScore = Infinity;
  list.forEach((el, j) => {
    if (j === cur) return;
    const p = center(el);
    const dy = down ? p.y - c.y : c.y - p.y;
    if (dy < 8) return;
    const score = dy + 2 * Math.abs(p.x - c.x);
    if (score < bestScore) { bestScore = score; best = el; }
  });
  return best || list[(cur + (down ? 1 : -1) + n) % n];
}

/**
 * freeScroll(): while it returns true, Up/Down scroll the page (a tap a little, held smoothly) instead of
 * jumping between items; Left/Right still move between the buttons.
 * @param {{onEscape?: () => void, escapeGoesHome?: boolean, freeScroll?: () => boolean}} opts
 */
export function enableNav(opts = {}) {
  const { onEscape, escapeGoesHome = true, freeScroll = () => false } = opts;
  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') stopHold();
  });
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (isTyping(e.target)) return;
    if (e.key === 'Escape') {
      if (onEscape) { e.preventDefault(); onEscape(); }
      else if (escapeGoesHome) { e.preventDefault(); goHome(); }
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      if (e.key === ' ' && e.target && e.target.tagName === 'A') { e.preventDefault(); e.target.click(); }
      return;
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && freeScroll()) {
      e.preventDefault();
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      if (e.repeat && holdDir === dir) return; // already gliding
      // nothing stays focused while reading, so Enter cannot press «◀ До новин» by accident
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      startHold(dir);
      return;
    }
    const list = navItems();
    if (!list.length) return;
    e.preventDefault();
    if (!stepOk(e)) return;
    const cur = list.indexOf(document.activeElement);
    const next = cur < 0 ? (list.find((x) => x.hasAttribute('data-autofocus')) || list[0]) : move(e.key, list, cur);
    focusItem(next);
  });
  window.addEventListener('load', () => { window.focus(); focusFirst(); });
}

/**
 * Floating corner (bottom right), shown only when the page is taller than the window: "▲ Вгору" / "▼ Вниз"
 * (each click moves one target from getTargets() at constant speed) and "◀ Назад", always at hand while scrolling.
 * back() / backLabel() default to the home page; the news reader and the saved-page dialog pass their own.
 * While freeScroll() is true (the news reader) ▲ ▼ are press-and-hold: a little per press, smoothly while held.
 * @param {() => Element[]} getTargets
 * @param {{back?: () => void, backLabel?: () => string, freeScroll?: () => boolean}} [opts]
 */
export function enableScrollButtons(getTargets, opts = {}) {
  const { back = goHome, backLabel = () => BACK_LABEL, freeScroll = () => false } = opts;
  let clickAt = 0;
  const step = (dir) => {
    const now = performance.now();
    if (!allowStep(true, now, clickAt)) return; // click throttle
    clickAt = now;
    const els = getTargets().filter((x) => x.getBoundingClientRect().height > 0);
    const gap = (x) => parseFloat(getComputedStyle(x).scrollMarginTop) || 28;
    const tops = els.map((x) => x.getBoundingClientRect().top + window.scrollY - gap(x));
    const i = pickIndex(tops, window.scrollY, dir);
    if (i < 0) { animateScrollTo(window.scrollY + dir * window.innerHeight * 0.8); return; }
    if (els[i].hasAttribute('data-nav')) els[i].focus({ preventScroll: true });
    animateScrollTo(tops[i]);
  };
  // In free-scroll mode press-and-hold: a short press moves a little, holding glides until released.
  const btn = (label, dir) => {
    const b = el('button', { class: 'big accent', type: 'button', onclick: () => { if (!freeScroll()) step(dir); } }, label);
    b.addEventListener('pointerdown', (e) => {
      if (!freeScroll() || e.button !== 0) return;
      e.preventDefault();
      try { b.setPointerCapture(e.pointerId); } catch { /* old browsers */ }
      startHold(dir);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, stopHold);
    return b;
  };
  const backBtn = el('button', { class: 'big muted back', type: 'button', onclick: () => back() }, backLabel());
  const box = el('div', { class: 'scrollbtns' }, btn('▲ Вгору', -1), btn('▼ Вниз', 1), backBtn);
  document.body.append(box);
  const refresh = () => {
    const long = document.documentElement.scrollHeight > window.innerHeight + 40;
    box.hidden = !long;
    document.body.classList.toggle('has-scrollbtns', long);
    backBtn.textContent = backLabel();
  };
  window.addEventListener('resize', refresh);
  new ResizeObserver(refresh).observe(document.body);
  refresh();
  return { refresh };
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

export const BACK_LABEL = '◀ Назад';

/** The "◀ Назад" button at the top left of every page: back to the home page. */
export function backButton(label = BACK_LABEL) {
  return el('a', { class: 'big muted back', href: HOME_PAGE, 'data-nav': true }, label);
}
