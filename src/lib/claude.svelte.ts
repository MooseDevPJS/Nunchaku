// Account + CLI bridge. In the plain browser preview there is no CLI, so the
// account shows as a preview and replies are placeholders.

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
/** Dev only: the browser preview talks to the real CLI through vite (`?live`, NK_LIVE=1). */
export const devLive = !inTauri && import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).has("live");
/** True when a real Claude Code is behind the UI. */
export const hasCli = inTauri || devLive;

export interface ClaudeStatus {
  installed: boolean;
  path: string | null;
  version: string | null;
  loggedIn: boolean;
  email: string | null;
  plan: string | null;
  authMethod: string | null;
  orgName: string | null;
  error: string | null;
}

export interface Usage {
  fiveHour: number | null; // 0-1
  fiveHourResets: number | null; // unix seconds
  sevenDay: number | null;
  sevenDayResets: number | null;
  at?: number; // when it was read (ms)
}

/** A slash command or skill the CLI offers in a folder. */
export interface SlashCommand {
  name: string;
  description: string;
  argumentHint?: string;
}

const PREFS_KEY = "nunchaku.cli.v1";

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

class Account {
  status = $state<ClaudeStatus | null>(null);
  checking = $state(false);
  waitingForLogin = $state(false);
  usage = $state<Usage | null>(null);
  customPath = $state<string>(localStorage.getItem(PREFS_KEY) ?? "");

  get connected() {
    return !!this.status?.installed && !!this.status?.loggedIn;
  }

  setCustomPath(p: string) {
    this.customPath = p;
    localStorage.setItem(PREFS_KEY, p);
    this.refresh();
  }

  async refresh() {
    if (!inTauri) {
      this.status = {
        installed: true,
        path: null,
        version: "preview",
        loggedIn: true,
        email: "you@example.com",
        plan: "pro",
        authMethod: "claude.ai",
        orgName: null,
        error: null,
      };
      return;
    }
    this.checking = true;
    try {
      this.status = await invoke<ClaudeStatus>("claude_status", { customPath: this.customPath || null });
      if (this.status.loggedIn) this.waitingForLogin = false;
    } finally {
      this.checking = false;
    }
  }

  async login() {
    if (!inTauri) return;
    await invoke("claude_login", { customPath: this.customPath || null });
    this.waitingForLogin = true;
    // The sign-in happens in a terminal and the browser; poll until it lands.
    const started = Date.now();
    const tick = async () => {
      if (!this.waitingForLogin || Date.now() - started > 5 * 60_000) {
        this.waitingForLogin = false;
        return;
      }
      await this.refresh();
      if (!this.connected) setTimeout(tick, 3000);
    };
    setTimeout(tick, 3000);
  }

  async logout() {
    if (!inTauri) return;
    await invoke("claude_logout", { customPath: this.customPath || null });
    await this.refresh();
  }

  /** From a `rate_limit_event` in the stream. */
  setUsage(info: any) {
    const w = info?.unifiedWindows ?? {};
    const prev = this.usage;
    this.usage = {
      fiveHour: w.five_hour?.utilization ?? prev?.fiveHour ?? null,
      fiveHourResets: w.five_hour?.resetsAt ?? info?.resetsAt ?? prev?.fiveHourResets ?? null,
      sevenDay: w.seven_day?.utilization ?? prev?.sevenDay ?? null,
      sevenDayResets: w.seven_day?.resetsAt ?? prev?.sevenDayResets ?? null,
      at: Date.now(),
    };
  }

  /** From a `get_usage` control response (percentages, ISO dates). */
  setPlanUsage(r: any) {
    const l = r?.rate_limits;
    if (!l) return;
    const pct = (x: any) => (x?.utilization_precise ?? x?.utilization) != null ? (x.utilization_precise ?? x.utilization) / 100 : null;
    const ts = (x: any) => (x?.resets_at ? Date.parse(x.resets_at) / 1000 : null);
    this.usage = {
      fiveHour: pct(l.five_hour),
      fiveHourResets: ts(l.five_hour),
      sevenDay: pct(l.seven_day),
      sevenDayResets: ts(l.seven_day),
      at: Date.now(),
    };
  }

  /** Slash commands and skills per project folder (from `initialize`). */
  commands = $state<Record<string, SlashCommand[]>>({});

  setCommands(cwd: string, list: any[] | undefined) {
    if (!Array.isArray(list)) return;
    this.commands[cwd] = list
      .filter((c) => c?.name && !String(c.name).startsWith("__"))
      .map((c) => ({ name: c.name, description: String(c.description ?? "").replace(/\s*\((user|project|bundled|plugin[^)]*)\)$/, ""), argumentHint: c.argumentHint || undefined }));
  }

  private probing = new Map<string, Promise<void>>();

  /** Reads commands and plan usage for a folder without using any tokens. */
  probe(cwd: string | null, force = false): Promise<void> {
    const key = cwd ?? "~";
    if (!inTauri) {
      if (!this.usage) this.usage = { fiveHour: 0.22, fiveHourResets: Date.now() / 1000 + 3 * 3600 + 1200, sevenDay: 0.34, sevenDayResets: Date.now() / 1000 + 4 * 86400, at: Date.now() };
      if (!this.commands[key]) this.commands[key] = PREVIEW_COMMANDS;
      return Promise.resolve();
    }
    if (!force && this.commands[key] && this.usage?.at && Date.now() - this.usage.at < 120_000) return Promise.resolve();
    const running = this.probing.get(key);
    if (running) return running;
    const p = invoke<any>("claude_probe", { cwd, customPath: this.customPath || null, extra: null })
      .then((r) => {
        this.setCommands(key, r?.init?.commands);
        this.setPlanUsage(r?.usage);
      })
      .catch(() => {})
      .finally(() => this.probing.delete(key));
    this.probing.set(key, p);
    return p;
  }
}

const PREVIEW_COMMANDS: SlashCommand[] = [
  { name: "compact", description: "Clear conversation history but keep a summary in context.", argumentHint: "<optional custom summarization instructions>" },
  { name: "review", description: "Review a pull request.", argumentHint: "[pr number]" },
  { name: "code-review", description: "Review the current changes." },
  { name: "context", description: "Show current context usage." },
  { name: "init", description: "Initialize a new CLAUDE.md file with codebase documentation." },
  { name: "security-review", description: "Complete a security review of the pending changes." },
];

export const account = new Account();

export interface StartArgs {
  chatId: string;
  cwd: string;
  model: string;
  permissionMode: string;
  effort: string;
  sessionId: string | null;
  forkAt: string | null;
}

/** Starts a chat's CLI process; `onEvent` receives every JSON line it prints. */
const devEvents = new Map<string, EventSource>();
async function post(path: string, body: unknown) {
  const r = await fetch(path, { method: "POST", body: JSON.stringify(body) });
  if (!r.ok) throw new Error(await r.text());
}

export async function startSession(args: StartArgs, onEvent: (e: any) => void): Promise<void> {
  if (devLive) {
    devEvents.get(args.chatId)?.close();
    await post("/__cli/start", args);
    const es = new EventSource(`/__cli/events?chat=${encodeURIComponent(args.chatId)}`);
    es.onmessage = (m) => {
      const e = JSON.parse(m.data);
      onEvent(e);
      if (e.type === "nunchaku_exit") es.close();
    };
    devEvents.set(args.chatId, es);
    return;
  }
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<any>();
  channel.onmessage = onEvent;
  await invoke("session_start", { args: { ...args, customPath: account.customPath || null }, onEvent: channel });
}

export async function writeSession(chatId: string, message: unknown): Promise<void> {
  if (devLive) return post("/__cli/write", { chatId, message });
  await invoke("session_write", { chatId, message });
}

export async function closeSession(chatId: string): Promise<void> {
  if (devLive) return post("/__cli/close", { chatId });
  if (inTauri) await invoke("session_close", { chatId });
}

export interface McpServer {
  name: string;
  status: string; // connected, pending, failed, needs-auth, disabled
  scope?: string;
  transport?: string;
}

/** MCP servers Claude Code would load in this folder, and their state. */
export async function mcpStatus(cwd: string): Promise<McpServer[]> {
  if (!inTauri) return [{ name: "github", status: "connected", scope: "user", transport: "http" }, { name: "postgres", status: "disabled", scope: "project", transport: "stdio" }];
  const r = await invoke<any>("claude_probe", { cwd, customPath: account.customPath || null, extra: [{ id: "mcp", request: { subtype: "mcp_status" } }] });
  return r?.mcp?.mcpServers ?? [];
}

/** Turns a server on or off for this folder (Claude Code remembers it). */
export async function mcpToggle(cwd: string, name: string, enabled: boolean): Promise<McpServer[]> {
  if (!inTauri) return (await mcpStatus(cwd)).map((m) => (m.name === name ? { ...m, status: enabled ? "connected" : "disabled" } : m));
  const r = await invoke<any>("claude_probe", {
    cwd,
    customPath: account.customPath || null,
    extra: [
      { id: "toggle", request: { subtype: "mcp_toggle", serverName: name, enabled } },
      { id: "mcp", request: { subtype: "mcp_status" } },
    ],
  });
  if (r?.toggle?.error) throw new Error(String(r.toggle.error));
  return r?.mcp?.mcpServers ?? [];
}

/** Project tools in Rust (src-tauri/src/tools.rs): files, images, CLAUDE.md, sessions, git. */
export async function tool<T = any>(cmd: string, args: Record<string, unknown>): Promise<T> {
  if (devLive) {
    const r = await fetch(`/__cli/tool?cmd=${cmd}`, { method: "POST", body: JSON.stringify(args) });
    const j = await r.json();
    if ("err" in j) throw new Error(j.err);
    return j.ok;
  }
  if (!inTauri) throw new Error("Only available in the desktop app.");
  return invoke<T>("tool", { cmd, args });
}

export type ShellEvent = { stream: "out" | "err"; text: string } | { exit: number | null };

/** Runs a `!` command in the project, streaming its output. */
export async function runShell(id: string, cwd: string, command: string, onEvent: (e: ShellEvent) => void): Promise<void> {
  if (devLive) {
    const r = await fetch("/__cli/shell", { method: "POST", body: JSON.stringify({ cwd, command }) });
    const j = await r.json();
    for (const e of j.events) onEvent(e);
    return;
  }
  if (!inTauri) {
    onEvent({ stream: "out", text: `$ ${command}\n(The browser preview can't run commands.)` });
    onEvent({ exit: 0 });
    return;
  }
  const { Channel } = await import("@tauri-apps/api/core");
  const channel = new Channel<ShellEvent>();
  channel.onmessage = onEvent;
  await invoke("shell_run", { id, cwd, command, onEvent: channel });
}

export async function killShell(id: string) {
  if (inTauri) await invoke("shell_kill", { id });
}

export async function pickFolder(): Promise<string | null> {
  if (!inTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ directory: true, multiple: false, title: "Add a project folder" });
  return typeof r === "string" ? r : null;
}

export async function pickFiles(defaultPath?: string): Promise<string[]> {
  if (!inTauri) return [];
  const { open } = await import("@tauri-apps/plugin-dialog");
  const r = await open({ multiple: true, defaultPath, title: "Attach files" });
  return Array.isArray(r) ? r : typeof r === "string" ? [r] : [];
}

export async function homeDir(): Promise<string | null> {
  if (!inTauri) return null;
  const { homeDir } = await import("@tauri-apps/api/path");
  return homeDir();
}
