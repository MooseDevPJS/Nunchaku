// Themes: every visual token the user can change, saved as named themes they
// can swap between. Built-ins follow Omarchy; custom themes are the user's own.

import { inTauri } from "./claude.svelte";

export type Token =
  | "background"
  | "surface"
  | "foreground"
  | "dim"
  | "muted"
  | "selection"
  | "accent"
  | "green"
  | "red"
  | "yellow"
  | "magenta"
  | "blue";

export const TOKENS: { key: Token; label: string; omarchy: string }[] = [
  { key: "background", label: "Window", omarchy: "background" },
  { key: "surface", label: "Panels", omarchy: "lighter_background" },
  { key: "foreground", label: "Text", omarchy: "foreground" },
  { key: "dim", label: "Secondary text", omarchy: "dark_foreground" },
  { key: "muted", label: "Faint text", omarchy: "muted" },
  { key: "selection", label: "Selection", omarchy: "selection" },
  { key: "accent", label: "Accent", omarchy: "accent" },
  { key: "green", label: "Added", omarchy: "green" },
  { key: "red", label: "Removed", omarchy: "red" },
  { key: "yellow", label: "Warning", omarchy: "yellow" },
  { key: "magenta", label: "Effort glow", omarchy: "magenta" },
  { key: "blue", label: "Galaxy", omarchy: "blue" },
];

export type Palette = Record<Token, string>;

const FALLBACK: Palette = {
  background: "#0b0b0b",
  surface: "#171717",
  foreground: "#d7dae0",
  dim: "#8d9199",
  muted: "#5a5f6b",
  selection: "#202329",
  accent: "#8fb4de",
  green: "#57d9a3",
  red: "#e5545a",
  yellow: "#ecc46a",
  magenta: "#a67cf0",
  blue: "#5aa2f0",
};

export type BackgroundMode = "transparent" | "solid" | "image";

export interface Background {
  mode: BackgroundMode;
  opacity: number; // 30-100, how solid the window is in transparent mode
  image: string | null; // file path (desktop) or data URL (browser preview)
  blur: number; // px, image mode
  dim: number; // 0-90, image mode
  panel: number; // 30-100, how solid panels are over the background
}

export interface Fonts {
  ui: string;
  uiFile: string | null;
  code: string;
  codeFile: string | null;
  size: number;
}

export interface Theme {
  id: string;
  name: string;
  kind: "live" | "omarchy" | "custom";
  /** omarchy theme id this palette came from (kind omarchy, or a custom fork) */
  base?: string;
  colors: Partial<Palette>;
  background: Background;
  font: Fonts;
}

export interface OmarchyTheme {
  id: string;
  name: string;
  colors: Record<string, string>;
  backgrounds: string[];
  current: boolean;
}

const DEFAULT_BG: Background = { mode: "transparent", opacity: 78, image: null, blur: 0, dim: 35, panel: 70 };
const DEFAULT_FONT: Fonts = { ui: "", uiFile: null, code: "", codeFile: null, size: 14 };
const ACTIVE_KEY = "nunchaku.theme.active";
const CUSTOM_KEY = "nunchaku.themes.custom"; // browser preview only

const uid = () => "t" + crypto.randomUUID().replace(/-/g, "").slice(0, 12);

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

function fromOmarchy(raw: Record<string, string>): Partial<Palette> {
  const p: Partial<Palette> = {};
  for (const t of TOKENS) if (raw[t.omarchy]) p[t.key] = raw[t.omarchy];
  return p;
}

let convert: ((p: string) => string) | null = null;
/** Something an <img> or CSS url() can load. */
export function fileUrl(path: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("data:") || path.startsWith("http") || path.startsWith("/__")) return path;
  return convert ? convert(path) : null;
}

const thumbs = $state<Record<string, string>>({});
const thumbPending = new Set<string>();
/** A small cached preview for gallery tiles; full-size until it's ready in the browser preview. */
export function thumbUrl(path: string | null, width = 360): string | null {
  if (!path) return null;
  if (!inTauri || path.startsWith("data:")) return fileUrl(path);
  const key = path + "@" + width;
  if (thumbs[key]) return thumbs[key];
  if (!thumbPending.has(key)) {
    thumbPending.add(key);
    invoke<string>("thumbnail", { path, width })
      .then((p) => (thumbs[key] = fileUrl(p) ?? ""))
      .catch(() => (thumbs[key] = ""));
  }
  return null;
}

export type Corners = "rounded" | "square";
const CORNERS_KEY = "nunchaku.corners.v1";

class Appearance {
  /** App-wide shape, kept across themes: rounded, or every corner square. */
  corners = $state<Corners>((localStorage.getItem(CORNERS_KEY) as Corners) === "square" ? "square" : "rounded");
  setCorners(c: Corners) {
    this.corners = c;
    localStorage.setItem(CORNERS_KEY, c);
  }

  custom = $state<Theme[]>([]);
  omarchy = $state<OmarchyTheme[]>([]);
  liveColors = $state<Partial<Palette>>({});
  activeId = $state<string>(localStorage.getItem(ACTIVE_KEY) ?? "live");
  desktopWallpaper = $state<string | null>(null);
  /** set briefly after a built-in was forked so the UI can say so */
  forkedFrom = $state<string | null>(null);

  get live(): Theme {
    const cur = this.omarchy.find((t) => t.current);
    return {
      id: "live",
      name: cur ? `Omarchy · ${cur.name}` : "Omarchy",
      kind: "live",
      base: cur?.id,
      colors: this.liveColors,
      background: { ...DEFAULT_BG },
      font: { ...DEFAULT_FONT },
    };
  }

  get builtins(): Theme[] {
    return this.omarchy.map((o) => ({
      id: "omarchy:" + o.id,
      name: o.name,
      kind: "omarchy" as const,
      base: o.id,
      colors: fromOmarchy(o.colors),
      background: { ...DEFAULT_BG },
      font: { ...DEFAULT_FONT },
    }));
  }

  get all(): Theme[] {
    return [this.live, ...this.custom, ...this.builtins];
  }

  get active(): Theme {
    return this.all.find((t) => t.id === this.activeId) ?? this.live;
  }

  color(key: Token, theme: Theme = this.active): string {
    return theme.colors[key] ?? (theme.kind === "custom" && theme.base === "live" ? this.liveColors[key] : undefined) ?? FALLBACK[key];
  }

  palette(theme: Theme = this.active): Palette {
    const p = {} as Palette;
    for (const t of TOKENS) p[t.key] = this.color(t.key, theme);
    return p;
  }

  wallpapersFor(theme: Theme): string[] {
    const base = theme.base ?? this.live.base;
    return this.omarchy.find((o) => o.id === base)?.backgrounds ?? [];
  }

  select(id: string) {
    this.activeId = id;
    localStorage.setItem(ACTIVE_KEY, id);
  }

  /** Returns an editable theme: the active one if custom, otherwise a new custom copy. */
  editable(): Theme {
    const a = this.active;
    if (a.kind === "custom") return this.custom.find((t) => t.id === a.id)!;
    const copy: Theme = {
      id: uid(),
      name: `${a.kind === "live" ? this.live.name.replace("Omarchy · ", "") : a.name} (mine)`,
      kind: "custom",
      base: a.base,
      colors: this.palette(a),
      background: structuredClone($state.snapshot(a.background)),
      font: structuredClone($state.snapshot(a.font)),
    };
    this.custom.unshift(copy);
    this.select(copy.id);
    this.forkedFrom = a.name;
    setTimeout(() => (this.forkedFrom = null), 4000);
    return this.custom[0];
  }

  update(fn: (t: Theme) => void) {
    const t = this.editable();
    fn(t);
    this.persist(t);
  }

  create(name = "New theme") {
    const t: Theme = {
      id: uid(),
      name,
      kind: "custom",
      base: this.active.base,
      colors: this.palette(),
      background: structuredClone($state.snapshot(this.active.background)),
      font: structuredClone($state.snapshot(this.active.font)),
    };
    this.custom.unshift(t);
    this.select(t.id);
    this.persist(this.custom[0]);
  }

  duplicate(id: string) {
    const src = this.all.find((t) => t.id === id);
    if (!src) return;
    const t: Theme = { ...structuredClone($state.snapshot(src)), id: uid(), kind: "custom", name: src.name + " copy", colors: this.palette(src) };
    this.custom.unshift(t);
    this.select(t.id);
    this.persist(this.custom[0]);
  }

  rename(id: string, name: string) {
    const t = this.custom.find((x) => x.id === id);
    if (!t || !name.trim()) return;
    t.name = name.trim();
    this.persist(t);
  }

  async remove(id: string) {
    this.custom = this.custom.filter((t) => t.id !== id);
    if (this.activeId === id) this.select("live");
    if (inTauri) await invoke("theme_delete", { id });
    else this.saveLocal();
  }

  private saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  persist(t: Theme) {
    clearTimeout(this.saveTimers.get(t.id));
    this.saveTimers.set(
      t.id,
      setTimeout(async () => {
        if (inTauri) await invoke("theme_save", { theme: $state.snapshot(t) });
        else this.saveLocal();
      }, 300),
    );
  }

  private saveLocal() {
    try {
      localStorage.setItem(CUSTOM_KEY, JSON.stringify($state.snapshot(this.custom)));
    } catch {
      // Quota: big data-URL images in the preview. Desktop stores files instead.
    }
  }

  /** Copies a picked file into the app library (desktop) and returns its path. */
  async importFile(path: string, kind: "image" | "font"): Promise<string> {
    return invoke<string>("library_import", { path, kind });
  }

  async load() {
    if (inTauri) {
      const core = await import("@tauri-apps/api/core");
      convert = core.convertFileSrc;
      const [live, omarchy, custom, wall] = await Promise.all([
        invoke<Record<string, string>>("omarchy_theme").catch(() => ({})),
        invoke<OmarchyTheme[]>("omarchy_themes").catch(() => []),
        invoke<Theme[]>("themes_list").catch(() => []),
        invoke<string | null>("omarchy_background").catch(() => null),
      ]);
      this.liveColors = fromOmarchy(live);
      this.omarchy = omarchy;
      this.custom = custom.map(normalize).sort((a, b) => a.name.localeCompare(b.name));
      this.desktopWallpaper = wall;
    } else {
      const r = await fetch("/__omarchy/theme").catch(() => null);
      this.liveColors = r?.ok ? fromOmarchy(await r.json()) : {};
      const t = await fetch("/__omarchy/themes").catch(() => null);
      this.omarchy = t?.ok ? await t.json() : [];
      try {
        this.custom = (JSON.parse(localStorage.getItem(CUSTOM_KEY) ?? "[]") as Theme[]).map(normalize);
      } catch {
        this.custom = [];
      }
      this.desktopWallpaper = "/__omarchy/background";
    }
  }

  /** Refresh only what Omarchy may have changed (theme switch on the desktop). */
  async refreshLive() {
    if (!inTauri) return;
    const live = await invoke<Record<string, string>>("omarchy_theme").catch(() => ({}));
    this.liveColors = fromOmarchy(live);
    const wall = await invoke<string | null>("omarchy_background").catch(() => null);
    this.desktopWallpaper = wall;
  }
}

function normalize(t: Theme): Theme {
  return {
    ...t,
    kind: "custom",
    colors: t.colors ?? {},
    background: { ...DEFAULT_BG, ...(t.background ?? {}) },
    font: { ...DEFAULT_FONT, ...(t.font ?? {}) },
  };
}

export const appearance = new Appearance();

/** Windows and macOS composite transparent webviews natively; Linux needs the
 *  WebKitGTK damage fix in src-tauri/src/webkit.rs, which is applied. */
export const transparencySupported = true;

const faces = new Map<string, FontFace>();
async function registerFace(family: string, src: string | null) {
  if (!src) return;
  const key = family + "|" + src;
  if (faces.has(key)) return;
  try {
    const face = new FontFace(family, `url("${src}")`);
    await face.load();
    document.fonts.add(face);
    faces.set(key, face);
  } catch {
    // Unreadable font file: fall back to the stack.
  }
}

const SYSTEM_UI = `system-ui, -apple-system, "Segoe UI", "Noto Sans", sans-serif`;
const SYSTEM_MONO = `ui-monospace, "JetBrainsMono Nerd Font", "JetBrains Mono", "SF Mono", Menlo, Consolas, monospace`;

/** Writes the active theme to CSS custom properties on <html>. */
export function applyAppearance(root: HTMLElement) {
  const theme = appearance.active;
  const p = appearance.palette(theme);
  for (const t of TOKENS) root.style.setProperty(`--${t.key}`, p[t.key]);

  root.dataset.corners = appearance.corners;
  const bg = theme.background;
  root.dataset.bg = bg.mode;
  root.style.setProperty("--window-alpha", `${bg.mode === "transparent" ? bg.opacity : 100}%`);
  root.style.setProperty("--panel-alpha", `${bg.panel}%`);
  root.style.setProperty("--bg-blur", `${bg.blur}px`);
  root.style.setProperty("--bg-dim", `${bg.dim / 100}`);
  const img = bg.mode === "image" ? fileUrl(bg.image ?? appearance.desktopWallpaper) : null;
  root.style.setProperty("--bg-image", img ? `url("${img}")` : "none");

  const f = theme.font;
  const uiSrc = fileUrl(f.uiFile);
  const codeSrc = fileUrl(f.codeFile);
  if (uiSrc) registerFace("Nunchaku UI", uiSrc);
  if (codeSrc) registerFace("Nunchaku Code", codeSrc);
  const ui = uiSrc ? `"Nunchaku UI", ` : f.ui ? `"${f.ui}", ` : "";
  const code = codeSrc ? `"Nunchaku Code", ` : f.code ? `"${f.code}", ` : "";
  root.style.setProperty("--font-ui", ui + SYSTEM_UI);
  root.style.setProperty("--font-code", code + SYSTEM_MONO);
  root.style.setProperty("--text-size", `${f.size}px`);
}
