import { defineConfig, type Plugin } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { readFileSync, existsSync, createReadStream, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

/**
 * Dev only (NK_LIVE=1): runs the real `claude` CLI for the browser preview, so
 * the live-session flow can be tested in a headless browser. Mirrors the
 * Tauri commands in src-tauri/src/claude.rs.
 */
function cliDevBridge(): Plugin {
  const sessions = new Map<string, { child: ChildProcessWithoutNullStreams; listeners: Set<(l: string) => void>; backlog: string[] }>();
  const base = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--replay-user-messages", "--permission-prompt-tool", "stdio"];
  const env = { ...process.env, CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: "true" };
  const body = (req: any) => new Promise<any>((ok) => {
    let b = "";
    req.on("data", (c: any) => (b += c));
    req.on("end", () => ok(b ? JSON.parse(b) : {}));
  });
  const expand = (p: string) => (p.startsWith("~/") ? join(homedir(), p.slice(2)) : p);
  return {
    name: "nunchaku-cli-dev-bridge",
    apply: "serve",
    configureServer(server) {
      if (process.env.NK_LIVE !== "1") return;
      server.middlewares.use("/__cli/start", async (req, res) => {
        const a = await body(req);
        sessions.get(a.chatId)?.child.kill();
        const args = [...base, "--forward-subagent-text", "--model", a.model, "--permission-mode", a.permissionMode, "--effort", a.effort];
        if (a.sessionId) args.push("--resume", a.sessionId);
        if (a.sessionId && a.forkAt) args.push("--fork-session", "--resume-session-at", a.forkAt);
        const child = spawn("claude", args, { cwd: expand(a.cwd), env });
        const s = { child, listeners: new Set<(l: string) => void>(), backlog: [] as string[] };
        sessions.set(a.chatId, s);
        let buf = "";
        let err = "";
        const emit = (l: string) => (s.listeners.size ? s.listeners.forEach((f) => f(l)) : s.backlog.push(l));
        child.stdout.on("data", (c) => {
          buf += c;
          let i;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (line) emit(line);
          }
        });
        child.stderr.on("data", (c) => (err += c));
        child.on("exit", (code, signal) => {
          emit(JSON.stringify({ type: "nunchaku_exit", code: signal ? null : code, stderr: err.trim() }));
          if (sessions.get(a.chatId) === s) sessions.delete(a.chatId);
        });
        res.end("{}");
      });
      server.middlewares.use("/__cli/events", (req, res) => {
        const chat = new URL(req.url!, "http://x").searchParams.get("chat")!;
        const s = sessions.get(chat);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        if (!s) return res.end();
        const send = (l: string) => res.write(`data: ${l}\n\n`);
        s.backlog.splice(0).forEach(send);
        s.listeners.add(send);
        req.on("close", () => s.listeners.delete(send));
      });
      server.middlewares.use("/__cli/write", async (req, res) => {
        const a = await body(req);
        const s = sessions.get(a.chatId);
        if (!s) return (res.statusCode = 400), res.end("Session is not running");
        s.child.stdin.write(JSON.stringify(a.message) + "\n");
        res.end("{}");
      });
      // Same Rust code as the app: src-tauri/src/bin/nk-dev.rs → tools::dispatch.
      // Build it first: (cd src-tauri && cargo build --bin nk-dev --features nk-dev)
      server.middlewares.use("/__cli/tool", async (req, res) => {
        const cmd = new URL(req.url!, "http://x").searchParams.get("cmd")!;
        const a = await body(req);
        const child = spawn(join(process.cwd(), "src-tauri/target/debug/nk-dev"), [cmd]);
        let out = "";
        child.stdout.on("data", (c) => (out += c));
        child.on("close", () => res.end(out || JSON.stringify({ err: "nk-dev failed" })));
        child.stdin.end(JSON.stringify(a));
      });
      server.middlewares.use("/__cli/shell", async (req, res) => {
        const a = await body(req);
        const child = spawn(process.env.SHELL || "sh", ["-lc", a.command], { cwd: expand(a.cwd), env: { ...process.env, FORCE_COLOR: "1", CLICOLOR_FORCE: "1" } });
        const events: any[] = [];
        const lines = (stream: string) => (c: any) => String(c).split("\n").filter(Boolean).forEach((text) => events.push({ stream, text }));
        child.stdout.on("data", lines("out"));
        child.stderr.on("data", lines("err"));
        child.on("close", (code) => res.end(JSON.stringify({ events: [...events, { exit: code }] })));
      });
      server.middlewares.use("/__cli/close", async (req, res) => {
        const a = await body(req);
        const s = sessions.get(a.chatId);
        sessions.delete(a.chatId);
        s?.child.kill();
        res.end("{}");
      });
    },
  };
}

// Dev-only bridge so the plain browser preview sees the same Omarchy theme
// the Tauri shell reads natively (src-tauri/src/theme.rs).
function omarchyDevBridge(): Plugin {
  const state = process.env.XDG_STATE_HOME ?? join(homedir(), ".local/state");
  const current = join(state, "omarchy/current");
  const current0 = current;
  return {
    name: "omarchy-dev-bridge",
    configureServer(server) {
      server.middlewares.use("/__omarchy/theme", (_req, res) => {
        const file = join(current, "theme/colors.toml");
        const out: Record<string, string> = {};
        if (existsSync(file)) {
          for (const line of readFileSync(file, "utf8").split("\n")) {
            const m = line.match(/^\s*([a-z_]+)\s*=\s*"([^"]*)"/);
            if (m) out[m[1]] = m[2];
          }
        }
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(out));
      });
      // Replays a recorded `claude -p --output-format stream-json` run (set NK_REPLAY=/path/file.jsonl).
      server.middlewares.use("/__dev/replay", (_req, res) => {
        const file = process.env.NK_REPLAY;
        if (!file || !existsSync(file)) {
          res.statusCode = 404;
          return res.end();
        }
        res.setHeader("content-type", "text/plain");
        res.end(readFileSync(file, "utf8"));
      });
      // Every installed Omarchy theme, like src-tauri/src/library.rs omarchy_themes().
      server.middlewares.use("/__omarchy/themes", (_req, res) => {
        const parse = (file: string) => {
          const out: Record<string, string> = {};
          for (const line of readFileSync(file, "utf8").split("\n")) {
            const m = line.match(/^\s*([a-z_]+)\s*=\s*"([^"]*)"/);
            if (m) out[m[1]] = m[2];
          }
          return out;
        };
        const imgs = (d: string) =>
          existsSync(d) ? readdirSync(d).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort().map((f) => "/__omarchy/file?p=" + encodeURIComponent(join(d, f))) : [];
        const current = existsSync(join(current0, "theme.name")) ? readFileSync(join(current0, "theme.name"), "utf8").trim() : "";
        const seen = new Set<string>();
        const list: unknown[] = [];
        for (const root of [join(homedir(), ".config/omarchy/themes"), "/usr/share/omarchy/themes"]) {
          if (!existsSync(root)) continue;
          for (const id of readdirSync(root).sort()) {
            const dir = join(root, id);
            if (seen.has(id) || !existsSync(join(dir, "colors.toml"))) continue;
            seen.add(id);
            const name = id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
            list.push({ id, name, colors: parse(join(dir, "colors.toml")), backgrounds: [...imgs(join(dir, "backgrounds")), ...imgs(join(homedir(), ".config/omarchy/backgrounds", id))], current: id === current });
          }
        }
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(list));
      });
      server.middlewares.use("/__omarchy/file", (req, res) => {
        const p = new URL(req.url ?? "", "http://x").searchParams.get("p") ?? "";
        if (!/omarchy/.test(p) || !existsSync(p)) {
          res.statusCode = 404;
          return res.end();
        }
        createReadStream(realpathSync(p)).pipe(res);
      });
      server.middlewares.use("/__omarchy/background", (_req, res) => {
        const file = join(current, "background");
        if (!existsSync(file)) {
          res.statusCode = 404;
          return res.end();
        }
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [svelte(), omarchyDevBridge(), cliDevBridge()],
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: { target: "es2022" },
});
