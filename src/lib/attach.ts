// Composer helpers: images to send with a message, and the project's files
// for `@` mentions.

import type { Attachment } from "./chats.svelte";
import { tool, hasCli } from "./claude.svelte";

const MAX_SIDE = 1600; // Claude downsizes anything larger anyway
const THUMB = 240;

export const IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i;

function canvasFor(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Scales an image down to what Claude can use and makes a small thumbnail. */
export async function prepImage(blob: Blob, name?: string): Promise<Attachment> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  let mediaType = blob.type || "image/png";
  let data: string;
  if (scale < 1 || !/^image\/(png|jpeg|gif|webp)$/.test(mediaType) || blob.size > 3.5 * 1024 * 1024) {
    const c = canvasFor(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const png = c.toDataURL("image/png");
    // Photos compress far better as JPEG; screenshots stay PNG when small enough.
    const useJpeg = png.length > 3.5 * 1024 * 1024 * 1.37;
    const url = useJpeg ? c.toDataURL("image/jpeg", 0.88) : png;
    mediaType = useJpeg ? "image/jpeg" : "image/png";
    data = url.slice(url.indexOf(",") + 1);
  } else {
    data = await new Promise<string>((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(",") + 1));
      r.onerror = () => fail(r.error);
      r.readAsDataURL(blob);
    });
  }
  const ts = Math.min(1, THUMB / Math.max(bmp.width, bmp.height));
  const t = canvasFor(Math.max(1, Math.round(bmp.width * ts)), Math.max(1, Math.round(bmp.height * ts)));
  t.getContext("2d")!.drawImage(bmp, 0, 0, t.width, t.height);
  bmp.close();
  return { mediaType, data, thumb: t.toDataURL("image/jpeg", 0.8), name };
}

export function base64ToBlob(data: string, type: string): Blob {
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

/** An image file on disk (dropped or picked). */
export async function imageFromPath(path: string): Promise<Attachment> {
  const r = await tool<{ mediaType: string; data: string }>("read_image", { path });
  return prepImage(base64ToBlob(r.data, r.mediaType), path.split(/[\\/]/).pop());
}

/** The clipboard's image when the paste event didn't carry one (WebKitGTK). */
export async function clipboardImage(): Promise<Attachment | null> {
  try {
    const { readImage } = await import("@tauri-apps/plugin-clipboard-manager");
    const img = await readImage();
    const { width, height } = await img.size();
    const rgba = await img.rgba();
    const c = canvasFor(width, height);
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
    return blob ? prepImage(blob, "Pasted image") : null;
  } catch {
    return null;
  }
}

// ---------- @ mentions ----------

const cache = new Map<string, { at: number; files: Promise<string[]> }>();

/** The project's files (respecting .gitignore), cached for half a minute. */
export function projectFiles(cwd: string): Promise<string[]> {
  if (!hasCli) return Promise.resolve(["src/App.svelte", "src/lib/chats.svelte.ts", "src/lib/components/Composer.svelte", "src-tauri/src/claude.rs", "README.md", "DESIGN.md"]);
  const hit = cache.get(cwd);
  if (hit && Date.now() - hit.at < 30_000) return hit.files;
  const files = tool<string[]>("project_files", { cwd }).catch(() => []);
  cache.set(cwd, { at: Date.now(), files });
  return files;
}

/** Ranks paths for a query: file name matches first, then subsequence matches. */
export function rankFiles(files: string[], q: string, limit = 40): string[] {
  if (!q) return files.slice(0, limit);
  const ql = q.toLowerCase();
  const scored: { f: string; s: number }[] = [];
  for (const f of files) {
    const fl = f.toLowerCase();
    const base = fl.slice(fl.lastIndexOf("/") + 1);
    let s: number;
    if (base.startsWith(ql)) s = 0;
    else if (base.includes(ql)) s = 1;
    else if (fl.includes(ql)) s = 2;
    else {
      // Every query character in order, anywhere in the path.
      let i = 0;
      for (const ch of fl) if (ch === ql[i]) i++;
      if (i < ql.length) continue;
      s = 3;
    }
    scored.push({ f, s: s * 1000 + f.length });
  }
  return scored
    .sort((a, b) => a.s - b.s)
    .slice(0, limit)
    .map((x) => x.f);
}
