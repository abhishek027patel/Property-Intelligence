/**
 * A story told by scrolling: words move past as on any page while a picture behind them stays and changes. The page
 * scrolls as usual; nothing is held back or moved for the reader. This only writes two things on the element and the app
 * owns the styles:
 *   data-motion="on"  the reader allows motion. Without it the app shows the same story as an ordinary page.
 *   --at              how far the story is: 0 when the first step starts, 1 at the second, and so on.
 */

/** A step starts when its top is this far down the screen, so its picture is there when its words are read. */
export const STEP_LINE = 0.72;

/** top: where the story starts, from the top of the screen. All in pixels. */
export function storyAt(top: number, height: number, steps: number, screen: number): number {
  if (steps < 1 || height <= 0 || screen <= 0) return 0;
  return Math.min(steps, Math.max(0, ((screen * STEP_LINE - top) / height) * steps));
}

/** Follows the page while the story is on screen. Returns a function that stops it and leaves the still version. */
export function watchStory(element: HTMLElement, steps: number): () => void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0, seen = false;
  const update = () => { frame = 0; const r = element.getBoundingClientRect(); element.style.setProperty("--at", storyAt(r.top, r.height, steps, window.innerHeight).toFixed(3)); };
  const ask = () => { if (seen && !frame && !still.matches) frame = window.requestAnimationFrame(update); };
  const allow = () => { if (still.matches) { delete element.dataset.motion; element.style.removeProperty("--at"); } else { element.dataset.motion = "on"; update(); } };
  const near = new IntersectionObserver((e) => { seen = e.some((x) => x.isIntersecting); ask(); }, { rootMargin: "50% 0px" });
  allow();
  near.observe(element);
  still.addEventListener("change", allow);
  window.addEventListener("scroll", ask, { passive: true });
  window.addEventListener("resize", ask);
  return () => {
    near.disconnect();
    still.removeEventListener("change", allow);
    window.removeEventListener("scroll", ask);
    window.removeEventListener("resize", ask);
    if (frame) window.cancelAnimationFrame(frame);
    delete element.dataset.motion;
  };
}
