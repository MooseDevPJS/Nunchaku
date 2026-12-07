// One right-click menu for the whole app. Elements opt in with `use:menu`;
// text fields, selections, links and code blocks get sensible items for free.
// The webview's own menu (with Inspect) never shows.

import type { Component } from "svelte";
import { inTauri } from "./claude.svelte";

export type MenuEntry =
  | {
      label: string;
      icon?: Component<any>;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      action: () => unknown;
    }
  | "sep";

type Builder = (e: MouseEvent) => MenuEntry[];
const builders = new WeakMap<Element, Builder>();

/** Svelte action: `use:menu={() => [...]}`. Nearest element wins first; outer ones follow. */
export function menu(node: HTMLElement, build: Builder) {
  builders.set(node, build);
  node.dataset.menu = "";
  return {
    update(next: Builder) {
      builders.set(node, next);
    },
    destroy() {
      builders.delete(node);
    },
  };
}

class MenuState {
  open = $state(false);
  x = $state(0);
  y = $state(0);
  items = $state<MenuEntry[]>([]);
  /** element focused when the menu opened, so edit actions go back to it */
  target: HTMLElement | null = null;

  show(x: number, y: number, items: MenuEntry[], target: HTMLElement | null) {
    this.items = items;
    this.x = x;
    this.y = y;
    this.target = target;
    this.open = true;
  }
  close() {
    this.open = false;
  }
}
export const contextMenu = new MenuState();

// ---------- clipboard ----------
export async function copyText(text: string) {
  if (inTauri) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
  } else {
    await navigator.clipboard.writeText(text);
  }
}
export async function readText(): Promise<string> {
  try {
    if (inTauri) {
      const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
      return (await readText()) ?? "";
    }
    return await navigator.clipboard.readText();
  } catch {
    return "";
  }
}

function isEditable(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) return /^(text|search|url|email|password|number|)$/.test(el.type) && !el.readOnly && !el.disabled;
  return false;
}

function selectionText(): string {
  return window.getSelection()?.toString() ?? "";
}

import { Copy, ClipboardPaste, Scissors, Undo2, Redo2, TextSelect, ExternalLink, Link, Code } from "@lucide/svelte";

function editItems(el: HTMLInputElement | HTMLTextAreaElement): MenuEntry[] {
  const hasSel = (el.selectionEnd ?? 0) > (el.selectionStart ?? 0);
  return [
    { label: "Undo", icon: Undo2, shortcut: "Ctrl Z", action: () => (el.focus(), document.execCommand("undo")) },
    { label: "Redo", icon: Redo2, shortcut: "Ctrl Shift Z", action: () => (el.focus(), document.execCommand("redo")) },
    "sep",
    {
      label: "Cut",
      icon: Scissors,
      shortcut: "Ctrl X",
      disabled: !hasSel,
      action: async () => {
        await copyText(el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0));
        el.focus();
        document.execCommand("delete");
      },
    },
    { label: "Copy", icon: Copy, shortcut: "Ctrl C", disabled: !hasSel, action: () => copyText(el.value.slice(el.selectionStart ?? 0, el.selectionEnd ?? 0)) },
    {
      label: "Paste",
      icon: ClipboardPaste,
      shortcut: "Ctrl V",
      action: async () => {
        const t = await readText();
        el.focus();
        if (t) document.execCommand("insertText", false, t);
      },
    },
    "sep",
    { label: "Select all", icon: TextSelect, shortcut: "Ctrl A", action: () => (el.focus(), el.select()) },
  ];
}

/** Builds the items for a right-click at `e`. */
export function buildMenu(e: MouseEvent): MenuEntry[] {
  const target = e.target as HTMLElement;
  const groups: MenuEntry[][] = [];

  if (isEditable(target)) {
    groups.push(editItems(target));
  } else {
    const sel = selectionText();
    if (sel.trim()) groups.push([{ label: "Copy", icon: Copy, shortcut: "Ctrl C", action: () => copyText(sel) }]);

    const a = target.closest<HTMLAnchorElement>("a[href]");
    if (a) {
      groups.push([
        {
          label: "Open link",
          icon: ExternalLink,
          action: async () => {
            if (inTauri) (await import("@tauri-apps/plugin-opener")).openUrl(a.href);
            else window.open(a.href, "_blank");
          },
        },
        { label: "Copy link", icon: Link, action: () => copyText(a.href) },
      ]);
    }

    const pre = target.closest<HTMLElement>(".prose pre");
    if (pre) groups.push([{ label: "Copy code", icon: Code, action: () => copyText(pre.innerText) }]);
  }

  // The nearest registered menu only, so menus stay short. The app-wide
  // menu (marked data-menu-fallback) shows only when nothing else applies.
  for (let n: Element | null = target; n; n = n.parentElement) {
    const b = builders.get(n);
    if (!b) continue;
    if ((n as HTMLElement).hasAttribute("data-menu-fallback") && groups.length) break;
    const items = b(e).filter(Boolean);
    if (items.length) {
      groups.push(items);
      break;
    }
  }

  const out: MenuEntry[] = [];
  const seen = new Set<string>();
  for (const g of groups) {
    const fresh = g.filter((i) => i === "sep" || !seen.has(i.label));
    if (!fresh.some((i) => i !== "sep")) continue;
    if (out.length) out.push("sep");
    for (const i of fresh) {
      if (i !== "sep") seen.add(i.label);
      out.push(i);
    }
  }
  // Tidy separators.
  return out.filter((i, k, arr) => i !== "sep" || (k > 0 && k < arr.length - 1 && arr[k - 1] !== "sep"));
}
