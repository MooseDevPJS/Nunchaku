// Motion helpers. Everything here uses transform, opacity and small filters,
// and respects prefers-reduced-motion by dropping movement but keeping fades.

import { cubicOut, backOut } from "svelte/easing";
import type { TransitionConfig } from "svelte/transition";

export const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
export const EASE_SPRING = "cubic-bezier(0.34, 1.25, 0.64, 1)";
export const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

export function reduced(): boolean {
  return typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Fade + short rise. The default entrance for content (no filters: they rasterise every frame). */
export function rise(node: Element, { delay = 0, duration = 340, y = 8 } = {}): TransitionConfig {
  if (reduced()) return { delay, duration: 160, css: (t) => `opacity:${t}` };
  return {
    delay,
    duration,
    easing: cubicOut,
    css: (t, u) => `opacity:${t}; transform:translate3d(0, ${u * y}px, 0)`,
  };
}

/** Scale out of an origin, for menus and popovers. */
export function pop(node: Element, { delay = 0, duration = 240, from = 0.94, y = -4 } = {}): TransitionConfig {
  if (reduced()) return { delay, duration: 120, css: (t) => `opacity:${t}` };
  return {
    delay,
    duration,
    easing: backOut,
    css: (t, u) => `opacity:${Math.min(1, t * 1.6)}; transform:translateY(${u * y}px) scale(${from + (1 - from) * t})`,
  };
}

/** Quick exit for anything that popped. */
export function shrink(node: Element, { duration = 140, to = 0.96 } = {}): TransitionConfig {
  return {
    duration: reduced() ? 100 : duration,
    easing: (t) => t * t,
    css: (t) => `opacity:${t}; transform:scale(${reduced() ? 1 : to + (1 - to) * t})`,
  };
}

/** Horizontal slide used for tab content; direction comes from the caller. */
export function slideX(node: Element, { dir = 1, duration = 300, x = 18 } = {}): TransitionConfig {
  if (reduced()) return { duration: 160, css: (t) => `opacity:${t}` };
  return { duration, easing: cubicOut, css: (t, u) => `opacity:${t}; transform:translateX(${u * x * dir}px)` };
}

/** Height + fade for rows entering or leaving a list. */
export function row(node: Element, { duration = 260, delay = 0 } = {}): TransitionConfig {
  const h = (node as HTMLElement).offsetHeight;
  if (reduced()) return { duration: 140, css: (t) => `opacity:${t}` };
  return {
    delay,
    duration,
    easing: cubicOut,
    css: (t, u) => `opacity:${t}; height:${t * h}px; transform:translateX(${-u * 10}px); overflow:hidden`,
  };
}

/** FLIP: animate an element from a previous box to where layout put it now. */
export function flipFrom(el: HTMLElement, first: DOMRect, { duration = 420, easing = EASE_SPRING, scale = false } = {}) {
  if (reduced()) return;
  const last = el.getBoundingClientRect();
  const dx = first.left - last.left;
  const dy = first.top - last.top;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  const sx = scale ? first.width / last.width : 1;
  const sy = scale ? first.height / last.height : 1;
  el.animate(
    [
      { transformOrigin: "top left", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
      { transformOrigin: "top left", transform: "none" },
    ],
    { duration, easing },
  );
}

/** One-shot keyframe on an element, restarting it if it's already running. */
export function kick(el: Element | null | undefined, keyframes: Keyframe[], opts: KeyframeAnimationOptions) {
  if (!el || reduced()) return;
  el.getAnimations().forEach((a) => a.id === "kick" && a.cancel());
  const a = el.animate(keyframes, opts);
  a.id = "kick";
}

/** Where the composer was when a message was sent, so the bubble can fly from it. */
export const launch: { rect: DOMRect | null; messageId: string | null; composer: DOMRect | null } = {
  rect: null,
  messageId: null,
  composer: null,
};
