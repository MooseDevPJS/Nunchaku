// In-app updates from GitHub Releases (tauri-plugin-updater). Releases are
// signed; the app only installs updates signed with the project's key.

import { inTauri } from "./claude.svelte";

type Phase = "idle" | "checking" | "available" | "downloading" | "ready" | "current" | "error";

class Updater {
  phase = $state<Phase>("idle");
  version = $state<string | null>(null);
  notes = $state<string | null>(null);
  progress = $state(0); // 0-1
  error = $state<string | null>(null);
  current = $state<string | null>(null);
  private update: any = null;

  async init() {
    if (!inTauri) return;
    const { getVersion } = await import("@tauri-apps/api/app");
    this.current = await getVersion();
    setTimeout(() => this.check(true), 8000);
    setInterval(() => this.check(true), 6 * 3600_000);
  }

  /** quiet: background checks don't surface "up to date" or errors. */
  async check(quiet = false) {
    if (!inTauri || this.phase === "downloading" || this.phase === "ready") return;
    if (!quiet) this.phase = "checking";
    this.error = null;
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const u = await check();
      if (u) {
        this.update = u;
        this.version = u.version;
        this.notes = u.body ?? null;
        this.phase = "available";
      } else if (!quiet) this.phase = "current";
      else if (this.phase === "checking") this.phase = "idle";
    } catch (e) {
      if (!quiet) {
        this.phase = "error";
        this.error = String(e).replace(/^Error: /, "");
      }
    }
  }

  async install() {
    if (!this.update) return;
    this.phase = "downloading";
    this.progress = 0;
    let total = 0;
    let got = 0;
    try {
      await this.update.downloadAndInstall((ev: any) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        else if (ev.event === "Progress") {
          got += ev.data.chunkLength;
          this.progress = total ? Math.min(1, got / total) : 0;
        }
      });
      this.phase = "ready";
    } catch (e) {
      this.phase = "error";
      this.error = String(e).replace(/^Error: /, "");
    }
  }

  async restart() {
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  }
}

export const updater = new Updater();
