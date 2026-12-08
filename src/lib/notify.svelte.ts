// Desktop notifications: Claude finished a long reply, or needs an answer,
// while you're looking at another chat or another window.

import { inTauri } from "./claude.svelte";

const KEY = "nunchaku.notify.v1";

class Notify {
  enabled = $state(localStorage.getItem(KEY) !== "off");
  private allowed: boolean | null = null;

  set(on: boolean) {
    this.enabled = on;
    localStorage.setItem(KEY, on ? "on" : "off");
    if (on) this.permission();
  }

  private async permission(): Promise<boolean> {
    if (!inTauri) return false;
    if (this.allowed !== null) return this.allowed;
    const n = await import("@tauri-apps/plugin-notification");
    let ok = await n.isPermissionGranted();
    if (!ok) ok = (await n.requestPermission()) === "granted";
    this.allowed = ok;
    return ok;
  }

  /** Only when you'd otherwise miss it: the window is in the background or another chat is open. */
  async send(title: string, body: string, opts: { force?: boolean } = {}) {
    if (!this.enabled || !inTauri) return;
    if (!opts.force && document.hasFocus()) return;
    if (!(await this.permission())) return;
    const n = await import("@tauri-apps/plugin-notification");
    n.sendNotification({ title, body: body.length > 140 ? body.slice(0, 138) + "…" : body });
  }
}

export const notify = new Notify();
