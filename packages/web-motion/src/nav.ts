/**
 * Navigation bar that hides while the reader scrolls down and comes back as soon as they scroll up.
 * The app owns the styles: this only sets data attributes on the element.
 *   data-nav-scrolled="true"  the page has left the top (compact look)
 *   data-nav-hidden="true"    the bar should slide out of view
 * The bar never hides near the top of the page, while keyboard focus is inside it, or while the
 * element carries data-nav-pinned="true" (for example, an open mobile menu).
 */

export interface NavState {
  hidden: boolean;
  scrolled: boolean;
}

export interface NavOptions {
  /** Scroll distance, in pixels, below which the bar is always shown. */
  revealTop: number;
  /** Smallest movement, in pixels, that counts as a change of direction (ignores trackpad jitter). */
  threshold: number;
}

export const NAV_DEFAULTS: NavOptions = { revealTop: 96, threshold: 8 };

/** Pure rule: the next state after the page moved from lastY to y. */
export function nextNavState(prev: NavState, lastY: number, y: number, options: NavOptions = NAV_DEFAULTS): NavState {
  const scrolled = y > 8;
  if (y <= options.revealTop) return { hidden: false, scrolled };
  const delta = y - lastY;
  if (Math.abs(delta) < options.threshold) return { hidden: prev.hidden, scrolled };
  return { hidden: delta > 0, scrolled };
}

/** Attaches the behaviour to a navigation element. Returns a function that removes it. */
export function watchNav(element: HTMLElement, options: NavOptions = NAV_DEFAULTS): () => void {
  let state: NavState = { hidden: false, scrolled: false };
  let lastY = window.scrollY;
  let frame = 0;

  const apply = () => {
    const pinned = element.dataset.navPinned === "true" || element.contains(document.activeElement);
    element.dataset.navHidden = String(state.hidden && !pinned);
    element.dataset.navScrolled = String(state.scrolled);
  };

  const update = () => {
    frame = 0;
    const y = window.scrollY;
    const next = nextNavState(state, lastY, y, options);
    // Only remember the position once it counted, so slow scrolling still adds up past the threshold.
    if (next.hidden !== state.hidden || Math.abs(y - lastY) >= options.threshold || y <= options.revealTop) lastY = y;
    state = next;
    apply();
  };

  const onScroll = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };
  const onFocus = () => {
    state = { ...state, hidden: false };
    apply();
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  element.addEventListener("focusin", onFocus);
  update();
  return () => {
    window.removeEventListener("scroll", onScroll);
    element.removeEventListener("focusin", onFocus);
    if (frame) window.cancelAnimationFrame(frame);
  };
}
