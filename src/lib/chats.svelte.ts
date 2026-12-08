import { account, inTauri, hasCli, devLive, startSession, writeSession, closeSession, tool, runShell, killShell } from "./claude.svelte";
import type { EffortId } from "./components/Effort.svelte";
import { notify } from "./notify.svelte";

/** A permission prompt from Claude Code, waiting on (or answered by) the user. */
export interface Ask {
  requestId: string;
  state: "pending" | "allowed" | "always" | "denied" | "cancelled";
  input: any;
  suggestions: any[];
  reason?: string;
  answers?: Record<string, string>;
}

/** A background sub-agent's state, from task_* events. */
export interface TaskInfo {
  status: string;
  progress?: string;
  summary?: string;
  tokens?: number;
  toolUses?: number;
}

/** An image to send with a message. */
export interface Attachment {
  mediaType: string;
  data: string; // base64
  thumb: string; // small data URL to show
  name?: string;
}

export type Part =
  | { kind: "text"; text: string }
  | {
      kind: "tool";
      id: string;
      name: string;
      input: any;
      result?: string;
      isError?: boolean;
      done: boolean;
      ask?: Ask;
      /** Sub-agent (Agent/Task) work, folded under its row. */
      children?: Part[];
      task?: TaskInfo;
    }
  | { kind: "image"; thumb: string; name?: string }
  | { kind: "shell"; id: string; command: string; output: string; code?: number | null; running: boolean; shared?: boolean; hook?: boolean }
  | { kind: "error"; text: string }
  | { kind: "note"; text: string }
  | { kind: "compact"; pre: number; post: number };

export interface Message {
  id: string;
  /** "shell": a `!` command the user ran in the project. */
  role: "user" | "assistant" | "shell";
  parts: Part[];
  meta?: string;
  /** User messages: the CLI's id for it, used to rewind files and the chat. */
  uuid?: string;
  /** User messages sent while Claude was working, not picked up yet. */
  queued?: boolean;
  /** Assistant messages: the CLI id of its last message, a point to fork from. */
  tail?: string;
}

/** How full the chat's context window is, from `get_context_usage`. */
export interface Ctx {
  used: number;
  max: number;
  pct: number;
  cats: { name: string; tokens: number }[];
  at: number;
}

export interface Chat {
  id: string;
  title: string;
  projectId: string;
  updatedAt: number;
  sessionId: string | null;
  messages: Message[];
  /** After a rewind: continue a copy of the session from this message. */
  forkAt?: string | null;
  ctx?: Ctx | null;
  /** Tokens this chat has used so far. */
  tokens?: { input: number; cached: number; output: number };
  /** Each chat keeps its own model and effort (defaults come from its project). */
  model?: ModelId;
  effort?: EffortId;
  /** Chats in their own git worktree run there instead of the project folder. */
  cwd?: string;
  branch?: string;
  /** `!` command output waiting to be shared with Claude in the next message. */
  pendingShell?: string[];
}

export interface Project {
  id: string;
  name: string;
  path: string;
  /** Defaults for new chats in this project. */
  model?: ModelId;
  effort?: EffortId;
  /** Runs after a reply in which Claude edited files (formatter, tests…). */
  afterEdit?: string;
}

export const MODELS = [
  { id: "opus", name: "Opus", note: "Most capable" },
  { id: "sonnet", name: "Sonnet", note: "Everyday work" },
  { id: "haiku", name: "Haiku", note: "Fastest" },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];

export const MODES = [
  { id: "default", name: "Ask first", note: "Asks you before it edits files or runs commands." },
  { id: "acceptEdits", name: "Edits only", note: "Edits files freely. Asks before running commands." },
  { id: "auto", name: "Auto", note: "Decides what's safe on its own. Asks about the rest." },
  { id: "plan", name: "Plan only", note: "Reads and writes a plan. Changes nothing until you approve it." },
  { id: "bypassPermissions", name: "Full access", note: "Runs anything without asking." },
] as const;
export type ModeId = (typeof MODES)[number]["id"];

const KEY = "nunchaku.chats.v1";
const uid = () => crypto.randomUUID();

// ---------- Sample data for the browser preview only ----------
function demo(): { projects: Project[]; chats: Chat[] } {
  const now = Date.now();
  const h = 3600_000;
  return {
    projects: [
      { id: "nunchaku", name: "nunchaku", path: "~/code/nunchaku" },
      { id: "website", name: "website", path: "~/code/website" },
    ],
    chats: [
      {
        id: "c1",
        title: "Read Omarchy colors at startup",
        projectId: "nunchaku",
        updatedAt: now,
        sessionId: null,
        messages: [
          { id: "m1", role: "user", parts: [{ kind: "text", text: "Load the active Omarchy theme colours at startup and pass them to the frontend." }] },
          {
            id: "m2",
            role: "assistant",
            meta: "Sonnet · 18s",
            parts: [
              { kind: "text", text: "I'll read `colors.toml` from Omarchy's state directory in Rust and expose it as a Tauri command." },
              { kind: "tool", id: "t1", name: "Bash", input: { command: "ls ~/.local/state/omarchy/current/theme" }, result: "alacritty.toml  backgrounds  colors.toml  foot.ini", done: true },
              { kind: "tool", id: "t2", name: "Read", input: { file_path: "src-tauri/src/lib.rs" }, result: "…", done: true },
              {
                kind: "tool",
                id: "t3",
                name: "Edit",
                input: { file_path: "src-tauri/src/theme.rs", old_string: "// TODO: theme", new_string: "#[tauri::command]\npub fn omarchy_theme() -> HashMap<String, String> {\n    read_theme().unwrap_or_default()\n}" },
                done: true,
              },
              { kind: "text", text: "Done. `omarchy_theme()` returns the palette as a map:\n\n- `background` → window\n- `lighter_background` → panel\n- `accent` → focus and send" },
            ],
          },
        ],
      },
      {
        id: "c2",
        title: "Clean the build output",
        projectId: "nunchaku",
        updatedAt: now - 2 * h,
        sessionId: null,
        tokens: { input: 1840, cached: 96200, output: 2310 },
        ctx: { used: 41200, max: 200000, pct: 21, at: now, cats: [{ name: "System prompt", tokens: 3500 }, { name: "System tools", tokens: 12800 }, { name: "Skills", tokens: 7300 }, { name: "Messages", tokens: 17600 }] },
        messages: [
          { id: "d1", role: "user", uuid: "u-d1", parts: [{ kind: "text", text: "The dist folder is stale. Clean it and rebuild." }] },
          {
            id: "d2",
            role: "assistant",
            parts: [
              { kind: "text", text: "I'll remove the old build and run a fresh one." },
              {
                kind: "tool",
                id: "t9",
                name: "Bash",
                input: { command: "rm -rf dist && npm run build", description: "Remove dist and rebuild" },
                done: false,
                ask: {
                  requestId: "r9",
                  state: "pending",
                  input: { command: "rm -rf dist && npm run build" },
                  reason: "Remove dist and rebuild",
                  suggestions: [{ type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm run build:*" }], behavior: "allow", destination: "localSettings" }],
                },
              },
            ],
          },
          { id: "d3", role: "user", queued: true, parts: [{ kind: "text", text: "Also bump the version to 0.2.0" }] },
        ],
      },
      { id: "c3", title: "Fix the contact form", projectId: "website", updatedAt: now - 26 * h, sessionId: null, messages: [] },
    ],
  };
}

function load() {
  // Live browser tests run in a scratch folder (VITE_NK_LIVE_DIR).
  if (devLive) return { projects: [{ id: "proto", name: "proto", path: import.meta.env.VITE_NK_LIVE_DIR ?? "/tmp/nunchaku-test" }], chats: [] };
  if (!inTauri) return demo();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      return { projects: d.projects ?? [], chats: d.chats ?? [], prefs: d.prefs ?? {} };
    }
  } catch {}
  return { projects: [] as Project[], chats: [] as Chat[] };
}

export function relTime(ts: number): string {
  const d = Date.now() - ts;
  if (d < 60_000) return "now";
  if (d < 3600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86400_000) return `${Math.floor(d / 3600_000)}h`;
  if (d < 2 * 86400_000) return "Yesterday";
  const date = new Date(ts);
  if (d < 7 * 86400_000) return date.toLocaleDateString("en", { weekday: "short" });
  return date.toLocaleDateString("en", { month: "short", day: "numeric" });
}

/** 25022 → "25k", 1840 → "1.8k", 1_250_000 → "1.25M" */
export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`;
  return String(n);
}

export const textOf = (m: Message) =>
  m.parts.map((p) => (p.kind === "text" || p.kind === "error" || p.kind === "note" ? p.text : "")).filter(Boolean).join("\n\n");

/** Tools that change files; the Changes panel lists them. */
export const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

const IDLE_CLOSE_MS = 15 * 60_000;

/**
 * Claude Code only runs a slash command at the start of a message. If one is
 * typed later on ("ciao /compact"), it moves to the front and the rest of the
 * text becomes its arguments.
 */
export function routeSlash(text: string, known: string[]): string {
  if (/^\/\S/.test(text)) return text;
  const m = text.match(/(^|\s)\/([\w:.-]+)(?=\s|$)/);
  if (!m || !known.includes(m[2])) return text;
  const rest = (text.slice(0, m.index! + m[1].length) + text.slice(m.index! + m[0].length)).replace(/\s+/g, " ").trim();
  return `/${m[2]}${rest ? " " + rest : ""}`;
}

const SHELL_SHARE_LIMIT = 10_000;
/** How `!` output reaches Claude: the same tags Claude Code's bash mode uses. */
function shellContext(command: string, output: string, code: number | null | undefined) {
  const out = output.length > SHELL_SHARE_LIMIT ? output.slice(-SHELL_SHARE_LIMIT) + "\n[earlier output cut]" : output;
  return `<bash-input>${command}</bash-input>\n<bash-stdout>${stripAnsi(out)}</bash-stdout>${code ? `\n<bash-exit-code>${code}</bash-exit-code>` : ""}`;
}
export const stripAnsi = (s: string) => s.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)/g, "");

/** One chat's running `claude` process, seen from the frontend. */
class Live {
  key: string;
  reqs = new Map<string, { ok: (r: any) => void; fail: (e: Error) => void }>();
  turn: Turn | null = null;
  /** User messages written to the process and not yet picked up. */
  queue: Message[] = [];
  lastUse = Date.now();
  constructor(
    public chatId: string,
    key: string,
  ) {
    this.key = key;
  }
}

class Store {
  projects = $state<Project[]>([]);
  chats = $state<Chat[]>([]);
  activeId = $state<string | null>(null);
  draftProjectId = $state<string | null>(null);
  /** Used when a project has no default of its own. */
  defaultModel = $state<ModelId>("sonnet");
  defaultEffort = $state<EffortId>("high");
  /** Model and effort for the chat about to be started. */
  draftModel = $state<ModelId>("sonnet");
  draftEffort = $state<EffortId>("high");
  mode = $state<ModeId>("default");
  /** chatId -> true while Claude is working on that chat */
  running = $state<Record<string, boolean>>({});
  /** chatId -> what Claude is doing right now, when it's not plain work */
  activity = $state<Record<string, string>>({});
  /** chatId -> number of permission prompts waiting for the user */
  asking = $state<Record<string, number>>({});
  private lives = new Map<string, Live>();

  constructor() {
    const d: any = load();
    this.projects = d.projects;
    this.chats = d.chats;
    this.defaultModel = d.prefs?.model ?? "sonnet";
    this.mode = d.prefs?.mode ?? "default";
    this.defaultEffort = d.prefs?.effort ?? "high";
    this.activeId = hasCli ? null : "c1";
    this.draftProjectId = this.projects[0]?.id ?? null;
    this.resetDraft();
    if (!hasCli) this.asking = { c2: 1 };
    // Idle processes are closed after a while; the next message resumes them.
    setInterval(() => {
      for (const live of this.lives.values())
        if (!this.running[live.chatId] && Date.now() - live.lastUse > IDLE_CLOSE_MS) this.close(live.chatId);
    }, 60_000);
  }

  save() {
    if (!inTauri) return;
    localStorage.setItem(KEY, JSON.stringify({ projects: this.projects, chats: this.chats, prefs: { model: this.defaultModel, mode: this.mode, effort: this.defaultEffort } }));
  }

  get active(): Chat | null {
    return this.chats.find((c) => c.id === this.activeId) ?? null;
  }

  get project(): Project | null {
    const id = this.active?.projectId ?? this.draftProjectId;
    return this.projects.find((p) => p.id === id) ?? null;
  }

  // ---------- Model and effort: per chat, defaulted per project ----------

  modelOf(chat: Chat): ModelId {
    return chat.model ?? this.projects.find((p) => p.id === chat.projectId)?.model ?? this.defaultModel;
  }
  effortOf(chat: Chat): EffortId {
    return chat.effort ?? this.projects.find((p) => p.id === chat.projectId)?.effort ?? this.defaultEffort;
  }
  /** The open chat's model (or the one a new chat will start with). */
  get model(): ModelId {
    return this.active ? this.modelOf(this.active) : this.draftModel;
  }
  set model(v: ModelId) {
    if (this.active) this.active.model = v;
    else this.draftModel = v;
  }
  get effort(): EffortId {
    return this.active ? this.effortOf(this.active) : this.draftEffort;
  }
  set effort(v: EffortId) {
    if (this.active) this.active.effort = v;
    else this.draftEffort = v;
  }
  /** The next new chat gets its own git worktree. */
  draftWorktree = $state(false);

  /** Where a chat's Claude runs: its worktree, or the project folder. */
  cwdOf(chat: Chat): string | null {
    return chat.cwd ?? this.projects.find((p) => p.id === chat.projectId)?.path ?? null;
  }

  /** A new chat starts from its project's defaults. */
  resetDraft() {
    const p = this.projects.find((x) => x.id === this.draftProjectId);
    this.draftModel = p?.model ?? this.defaultModel;
    this.draftEffort = p?.effort ?? this.defaultEffort;
  }
  setProjectDefaults(projectId: string, d: { model?: ModelId; effort?: EffortId }) {
    const p = this.projects.find((x) => x.id === projectId);
    if (!p) return;
    if (d.model) p.model = d.model;
    if (d.effort) p.effort = d.effort;
    if (!this.active && this.draftProjectId === projectId) this.resetDraft();
    this.save();
  }

  get busy(): boolean {
    return !!(this.activeId && this.running[this.activeId]);
  }

  chatsFor(projectId: string) {
    return this.chats.filter((c) => c.projectId === projectId).sort((a, b) => b.updatedAt - a.updatedAt);
  }

  addProject(path: string) {
    const existing = this.projects.find((p) => p.path === path);
    if (existing) {
      this.newChat(existing.id);
      return;
    }
    const name = path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
    const p = { id: uid(), name, path };
    this.projects.push(p);
    this.newChat(p.id);
  }

  removeProject(id: string) {
    for (const c of this.chats) if (c.projectId === id) this.close(c.id);
    this.projects = this.projects.filter((p) => p.id !== id);
    this.chats = this.chats.filter((c) => c.projectId !== id);
    if (this.draftProjectId === id) this.draftProjectId = this.projects[0]?.id ?? null;
    if (this.active === null) this.activeId = null;
  }

  /** Text the composer should pick up (e.g. "Edit and resend"). */
  prefill = $state<string | null>(null);
  /** Chat being renamed inline in the sidebar. */
  renaming = $state<string | null>(null);

  renameChat(id: string, title: string) {
    const c = this.chats.find((x) => x.id === id);
    if (c && title.trim()) c.title = title.trim();
  }

  removeChat(id: string) {
    this.close(id);
    this.chats = this.chats.filter((c) => c.id !== id);
    if (this.activeId === id) this.activeId = null;
  }

  newChat(projectId?: string, opts: { worktree?: boolean } = {}) {
    this.draftProjectId = projectId ?? this.project?.id ?? this.projects[0]?.id ?? null;
    this.activeId = null;
    this.draftWorktree = !!opts.worktree;
    this.resetDraft();
  }

  // ---------- The process behind a chat ----------

  private keyFor(chat: Chat) {
    return `${this.modelOf(chat)}|${this.effortOf(chat)}`;
  }

  /** Makes sure the chat has a running process with the current model and effort. */
  async ensure(chat: Chat, opts: { plain?: boolean } = {}): Promise<Live> {
    let live = this.lives.get(chat.id);
    if (live && (live.key === this.keyFor(chat) || this.running[chat.id] || opts.plain)) return live;
    if (live) await this.close(chat.id); // model or effort changed while idle
    const project = this.projects.find((p) => p.id === chat.projectId);
    if (!project) throw new Error("This chat's project folder was removed.");
    const cwd = this.cwdOf(chat)!;
    live = new Live(chat.id, this.keyFor(chat));
    this.lives.set(chat.id, live);
    const l = live;
    try {
      await startSession(
        {
          chatId: chat.id,
          cwd,
          model: this.modelOf(chat),
          permissionMode: this.mode,
          effort: this.effortOf(chat),
          sessionId: chat.sessionId,
          forkAt: opts.plain ? null : (chat.forkAt ?? null),
        },
        (e) => this.route(chat, l, e),
      );
    } catch (err) {
      this.lives.delete(chat.id);
      throw err;
    }
    this.control(l, "initialize")
      .then((r) => account.setCommands(project.path, r?.commands))
      .catch(() => {});
    return l;
  }

  async close(chatId: string) {
    const live = this.lives.get(chatId);
    if (!live) return;
    this.lives.delete(chatId);
    await closeSession(chatId).catch(() => {});
  }

  /** Sends a control request and resolves with the CLI's answer. */
  control(live: Live, subtype: string, extra: Record<string, unknown> = {}): Promise<any> {
    const id = uid();
    live.lastUse = Date.now();
    return new Promise((ok, fail) => {
      live.reqs.set(id, { ok, fail });
      setTimeout(() => live.reqs.delete(id) && fail(new Error("Claude Code didn't answer in time.")), 30_000);
      writeSession(live.chatId, { type: "control_request", request_id: id, request: { subtype, ...extra } }).catch((e) => {
        live.reqs.delete(id);
        fail(new Error(String(e)));
      });
    });
  }

  private route(chat: Chat, live: Live, e: any) {
    switch (e.type) {
      case "control_response": {
        const r = e.response ?? {};
        const req = live.reqs.get(r.request_id);
        if (!req) return;
        live.reqs.delete(r.request_id);
        if (r.subtype === "error") req.fail(new Error(r.error ?? "Request failed"));
        else req.ok(r.response ?? {});
        return;
      }
      case "control_request":
        this.onAsk(chat, live, e);
        return;
      case "control_cancel_request":
        for (const m of chat.messages)
          for (const p of m.parts) if (p.kind === "tool" && p.ask && p.ask.requestId === e.request_id && p.ask.state === "pending") p.ask.state = "cancelled";
        this.countAsks(chat);
        return;
      case "user":
        if (e.isReplay && !e.parent_tool_use_id) {
          this.onReplay(chat, live, e);
          return;
        }
        break;
      case "system":
        if (e.subtype === "status") {
          if (e.status === "compacting") this.activity[chat.id] = "Compacting";
          else delete this.activity[chat.id];
        } else if (e.subtype?.startsWith("task_")) {
          this.onTask(chat, e);
          return;
        }
        break;
      case "nunchaku_exit":
        if (this.lives.get(chat.id) === live) this.lives.delete(chat.id);
        for (const r of live.reqs.values()) r.fail(new Error("Claude Code closed."));
        live.reqs.clear();
        live.turn?.handle(e);
        live.turn = null;
        for (const m of live.queue) {
          m.queued = false;
          if (e.code !== null) m.parts.push({ kind: "note", text: "Not sent: Claude Code closed before reading it." });
        }
        live.queue = [];
        for (const m of chat.messages) for (const p of m.parts) if (p.kind === "tool" && p.ask?.state === "pending") p.ask.state = "cancelled";
        this.countAsks(chat);
        this.idle(chat);
        return;
    }
    // A sub-agent's own messages fold into its Agent row.
    if (e.parent_tool_use_id) {
      onSubagent(chat, e);
      return;
    }
    // Claude can carry on without a new message (a background agent
    // finished): that work gets its own reply.
    if (!live.turn && (e.type === "assistant" || (e.type === "stream_event" && e.event?.type === "message_start"))) this.beginTurn(chat, live, null);
    live.turn?.handle(e);
    if (e.type === "result" && live.turn) this.turnEnded(chat, live);
  }

  private onTask(chat: Chat, e: any) {
    const t = findTool(chat, e.tool_use_id);
    if (!t) return;
    const cur: TaskInfo = t.task ?? { status: "running" };
    if (e.subtype === "task_started") cur.status = "running";
    if (e.subtype === "task_progress") {
      cur.progress = String(e.description ?? "").replace(/^Running /, "");
      cur.tokens = e.usage?.total_tokens ?? cur.tokens;
      cur.toolUses = e.usage?.tool_uses ?? cur.toolUses;
    }
    if (e.subtype === "task_notification") {
      cur.status = e.status ?? "completed";
      cur.summary = e.summary ?? cur.summary;
      cur.tokens = e.usage?.total_tokens ?? cur.tokens;
      cur.toolUses = e.usage?.tool_uses ?? cur.toolUses;
    }
    t.task = { ...cur };
  }

  /** The CLI picked up a message we wrote. */
  private onReplay(chat: Chat, live: Live, e: any) {
    const content = typeof e.message?.content === "string" ? e.message.content : "";
    const stdout = content.match(/^<local-command-stdout>([\s\S]*)<\/local-command-stdout>$/);
    const head = live.queue.shift();
    if (head) {
      head.queued = false;
      if (!stdout) head.uuid = e.uuid;
      // Picked up while Claude was still working: what follows answers it.
      if (!live.turn || live.turn.user !== head) this.beginTurn(chat, live, head);
    }
    const out = stdout?.[1].trim();
    if (out && !/^Compacted\b/.test(out) && live.turn) live.turn.note(out);
  }

  private beginTurn(chat: Chat, live: Live, user: Message | null) {
    live.turn?.settle();
    const i = user ? chat.messages.indexOf(user) : -1;
    const msg: Message = { id: uid(), role: "assistant", parts: [] };
    chat.messages.splice(i < 0 ? chat.messages.length : i + 1, 0, msg);
    const proxied = chat.messages.find((m) => m.id === msg.id)!;
    live.turn = new Turn(chat, proxied, MODELS.find((m) => m.id === this.modelOf(chat))!.name, user);
    this.running[chat.id] = true;
  }

  private turnEnded(chat: Chat, live: Live) {
    const done = live.turn;
    live.turn = null;
    if (done) this.afterTurn(chat, done);
    live.lastUse = Date.now();
    chat.updatedAt = Date.now();
    const next = live.queue.find((m) => !chat.messages.some((x, i) => x === m && chat.messages[i + 1]?.role === "assistant"));
    if (next) this.beginTurn(chat, live, next);
    else this.idle(chat);
    this.refreshContext(chat);
    this.save();
  }

  /** Tell the user when a long reply lands somewhere they aren't looking, and run the project's after-edit command. */
  private afterTurn(chat: Chat, turn: Turn) {
    const secs = (Date.now() - turn.started) / 1000;
    const elsewhere = chat.id !== this.activeId;
    if (secs > 15 || elsewhere) {
      const reply = textOf(turn.msg).replace(/\s+/g, " ").trim();
      notify.send(chat.title, reply || "Claude finished.", { force: elsewhere });
    }
    const project = this.projects.find((p) => p.id === chat.projectId);
    const edited = turn.msg.parts.some((p) => p.kind === "tool" && EDIT_TOOLS.has(p.name) && p.done && !p.isError);
    if (project?.afterEdit?.trim() && edited) this.runShell(project.afterEdit.trim(), { chat, hook: true });
  }

  private idle(chat: Chat) {
    delete this.running[chat.id];
    delete this.activity[chat.id];
  }

  /** Reads the chat's context fill and the plan limits from its process. */
  async refreshContext(chat: Chat) {
    const live = this.lives.get(chat.id);
    if (!live) return;
    const [ctx, usage] = await Promise.allSettled([this.control(live, "get_context_usage"), this.control(live, "get_usage")]);
    if (ctx.status === "fulfilled" && ctx.value?.maxTokens) {
      const c = ctx.value;
      chat.ctx = {
        used: c.totalTokens ?? 0,
        max: c.maxTokens,
        pct: c.percentage ?? Math.round(((c.totalTokens ?? 0) / c.maxTokens) * 100),
        cats: (c.categories ?? []).filter((k: any) => k.kind === "used" && k.tokens > 0).map((k: any) => ({ name: k.name, tokens: k.tokens })),
        at: Date.now(),
      };
    }
    if (usage.status === "fulfilled") account.setPlanUsage(usage.value);
  }

  // ---------- Sending ----------

  async send(text: string, images: Attachment[] = []) {
    let chat = this.active;
    if (!chat) {
      const projectId = this.draftProjectId ?? this.projects[0]?.id;
      if (!projectId) return;
      const title = text.replace(/\s+/g, " ").trim() || (images.length ? "Image" : "New chat");
      this.chats.unshift({
        id: uid(),
        title: title.length > 48 ? title.slice(0, 46).trimEnd() + "…" : title,
        projectId,
        updatedAt: Date.now(),
        sessionId: null,
        messages: [],
        model: this.draftModel,
        effort: this.draftEffort,
      });
      chat = this.chats[0];
      this.activeId = chat.id;
      if (this.draftWorktree && hasCli) {
        this.draftWorktree = false;
        try {
          const project = this.projects.find((p) => p.id === projectId)!;
          const w = await tool<{ path: string; branch: string }>("worktree_add", { cwd: project.path, name: chat.id.slice(0, 8) });
          chat.cwd = w.path;
          chat.branch = w.branch;
        } catch (err) {
          chat.messages.push({ id: uid(), role: "assistant", parts: [{ kind: "error", text: `Couldn't create a worktree: ${String(err).replace(/^Error: /, "")}` }] });
          return;
        }
      }
    }
    // `/clear` means a fresh conversation, which in Nunchaku is a new chat.
    if (/^\/clear\s*$/.test(text)) {
      this.newChat(chat.projectId);
      return;
    }
    chat.updatedAt = Date.now();
    const wasBusy = !!this.running[chat.id];
    const parts: Part[] = [...images.map((im) => ({ kind: "image" as const, thumb: im.thumb, name: im.name })), ...(text ? [{ kind: "text" as const, text }] : [])];
    chat.messages.push({ id: uid(), role: "user", parts, queued: wasBusy });
    const user = chat.messages[chat.messages.length - 1];

    if (!hasCli) return this.preview(chat, user);

    let live: Live;
    try {
      live = await this.ensure(chat);
    } catch (err) {
      user.queued = false;
      chat.messages.push({ id: uid(), role: "assistant", parts: [{ kind: "error", text: String(err) }] });
      return;
    }
    live.queue.push(user);
    if (!live.turn) this.beginTurn(chat, live, user);

    // What Claude receives: slash commands moved to the front, `!` output
    // shared, images as image blocks.
    const known = (account.commands[this.cwdOf(chat) ?? ""] ?? account.commands[this.projects.find((p) => p.id === chat!.projectId)?.path ?? ""] ?? []).map((c) => c.name);
    let prompt = routeSlash(text, known);
    if (chat.pendingShell?.length && !prompt.startsWith("/")) {
      prompt = chat.pendingShell.join("\n\n") + (prompt ? "\n\n" + prompt : "");
      chat.pendingShell = [];
      for (const m of chat.messages) for (const p of m.parts) if (p.kind === "shell" && !p.running) p.shared = true;
    }
    const content = images.length
      ? [...images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } })), ...(prompt ? [{ type: "text", text: prompt }] : [])]
      : prompt;
    try {
      await writeSession(chat.id, { type: "user", message: { role: "user", content }, parent_tool_use_id: null, session_id: "" });
    } catch (err) {
      live.queue = live.queue.filter((m) => m !== user);
      user.queued = false;
      live.turn?.handle({ type: "nunchaku_exit", code: 1, stderr: String(err) });
      live.turn = null;
      this.idle(chat);
    }
  }

  /** `!command`: runs it in the project; its output goes to Claude with the next message. */
  async runShell(command: string, opts: { chat?: Chat; hook?: boolean } = {}) {
    let chat = opts.chat ?? this.active;
    if (!chat) {
      const projectId = this.draftProjectId ?? this.projects[0]?.id;
      if (!projectId) return;
      this.chats.unshift({ id: uid(), title: `!${command}`.slice(0, 48), projectId, updatedAt: Date.now(), sessionId: null, messages: [], model: this.draftModel, effort: this.draftEffort });
      chat = this.chats[0];
      this.activeId = chat.id;
    }
    const id = uid();
    chat.messages.push({ id: uid(), role: "shell", parts: [{ kind: "shell", id, command, output: "", running: true, hook: opts.hook }] });
    const part = chat.messages[chat.messages.length - 1].parts[0] as Extract<Part, { kind: "shell" }>;
    chat.updatedAt = Date.now();
    const c = chat;
    try {
      await runShell(id, this.cwdOf(c) ?? "~", command, (e) => {
        if ("exit" in e) {
          part.code = e.exit;
          part.running = false;
        } else if (part.output.length < 400_000) part.output += (part.output ? "\n" : "") + e.text;
      });
    } catch (err) {
      part.output += (part.output ? "\n" : "") + String(err);
      part.code = 1;
      part.running = false;
    }
    // Assign then read back: pushing to the fresh array would bypass the state proxy.
    if (!c.pendingShell) c.pendingShell = [];
    c.pendingShell.push(shellContext(command, part.output, part.code));
    this.save();
  }

  stopShell(id: string) {
    killShell(id);
  }

  // ---------- Export ----------

  /** The chat as Markdown: your messages, Claude's replies, tool calls in brief. */
  markdown(chat: Chat): string {
    const out = [`# ${chat.title}`, ""];
    for (const m of chat.messages) {
      if (m.role === "user") out.push("## You", "", textOf(m) || "_(image)_", "");
      else if (m.role === "shell")
        for (const p of m.parts) p.kind === "shell" && out.push("```console", `$ ${p.command}`, stripAnsi(p.output), "```", "");
      else {
        out.push("## Claude", "");
        for (const p of m.parts) {
          if (p.kind === "text" && p.text.trim()) out.push(p.text.trim(), "");
          else if (p.kind === "tool") {
            const i = p.input ?? {};
            const target = i.command ?? i.file_path ?? i.pattern ?? i.url ?? i.description ?? "";
            out.push(`> **${p.name}** ${target ? "`" + String(target).split("\n")[0] + "`" : ""}`, "");
          } else if (p.kind === "error") out.push(`> **Error:** ${p.text}`, "");
          else if (p.kind === "compact") out.push("_Conversation compacted._", "");
        }
      }
    }
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  async exportChat(chat: Chat): Promise<string | null> {
    const md = this.markdown(chat);
    if (!inTauri) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
      a.download = `${chat.title.replace(/[^\w\- ]+/g, "").trim() || "chat"}.md`;
      a.click();
      return a.download;
    }
    const { save } = await import("@tauri-apps/plugin-dialog");
    const path = await save({ defaultPath: `${chat.title.replace(/[^\w\- ]+/g, "").trim() || "chat"}.md`, filters: [{ name: "Markdown", extensions: ["md"] }] });
    if (!path) return null;
    await tool("write_text", { path, text: md });
    return path;
  }

  /** A message to scroll to and flash (from search). */
  focus = $state<string | null>(null);

  // ---------- Sessions started in a terminal ----------

  /** Turns a Claude Code session file into a chat that continues it. */
  async importSession(projectId: string, id: string, title: string): Promise<Chat> {
    const existing = this.chats.find((c) => c.sessionId === id);
    if (existing) {
      this.activeId = existing.id;
      return existing;
    }
    const project = this.projects.find((p) => p.id === projectId)!;
    const entries = await tool<any[]>("session_read", { cwd: project.path, id });
    const chat: Chat = { id: uid(), title: title.length > 48 ? title.slice(0, 46).trimEnd() + "…" : title, projectId, updatedAt: Date.now(), sessionId: id, messages: foldSession(entries) };
    this.chats.unshift(chat);
    this.activeId = chat.id;
    this.save();
    return this.chats[0];
  }

  /** Stops the current turn but keeps the session (and anything queued). */
  async stop() {
    const id = this.activeId;
    const live = id ? this.lives.get(id) : null;
    if (!id || !live) return;
    live.turn?.stopping();
    const chat = this.active!;
    for (const m of chat.messages) for (const p of m.parts) if (p.kind === "tool" && p.ask?.state === "pending") p.ask.state = "cancelled";
    this.countAsks(chat);
    const t = setTimeout(() => this.running[id] && this.close(id), 6000);
    await this.control(live, "interrupt").catch(() => this.close(id));
    if (!this.running[id]) clearTimeout(t);
  }

  setMode(id: ModeId) {
    this.mode = id;
    const live = this.activeId ? this.lives.get(this.activeId) : null;
    if (live) this.control(live, "set_permission_mode", { mode: id }).catch(() => {});
  }

  // ---------- Permission prompts ----------

  private onAsk(chat: Chat, live: Live, e: any) {
    const req = e.request ?? {};
    if (req.subtype !== "can_use_tool") {
      writeSession(chat.id, { type: "control_response", response: { subtype: "error", request_id: e.request_id, error: "Nunchaku can't answer this kind of request yet." } }).catch(() => {});
      return;
    }
    let tool = findTool(chat, req.tool_use_id);
    if (!tool) {
      const msg = live.turn?.msg ?? [...chat.messages].reverse().find((m) => m.role === "assistant");
      if (!msg) return;
      msg.parts.push({ kind: "tool", id: req.tool_use_id ?? uid(), name: req.tool_name, input: req.input ?? {}, done: false });
      tool = msg.parts[msg.parts.length - 1] as ToolPart;
    }
    tool.ask = {
      requestId: e.request_id,
      state: "pending",
      input: req.input ?? tool.input,
      suggestions: req.permission_suggestions ?? [],
      reason: req.decision_reason || req.description || (req.blocked_path ? `Needs access to ${req.blocked_path}` : undefined),
    };
    this.countAsks(chat);
    const what = req.tool_name === "Bash" ? `run ${req.input?.command ?? "a command"}` : req.tool_name === "ExitPlanMode" ? "start on its plan" : `use ${req.tool_name}`;
    notify.send(`${chat.title} · needs you`, `Claude wants to ${what}`, { force: chat.id !== this.activeId });
  }

  private countAsks(chat: Chat) {
    let n = 0;
    for (const m of chat.messages) for (const p of m.parts) if (p.kind === "tool" && p.ask?.state === "pending") n++;
    if (n) this.asking[chat.id] = n;
    else delete this.asking[chat.id];
  }

  /** Answers a permission prompt. */
  answer(chat: Chat, tool: ToolPart, how: "allow" | "always" | "deny", opts: { message?: string; answers?: Record<string, string> } = {}) {
    const ask = tool.ask;
    if (!ask || ask.state !== "pending") return;
    const input = opts.answers ? { ...ask.input, answers: opts.answers } : ask.input;
    const response =
      how === "deny"
        ? { behavior: "deny", message: opts.message?.trim() || "The user declined this.", interrupt: false }
        : { behavior: "allow", updatedInput: input, ...(how === "always" && ask.suggestions.length ? { updatedPermissions: ask.suggestions } : {}) };
    ask.state = how === "deny" ? "denied" : how === "always" ? "always" : "allowed";
    if (opts.answers) ask.answers = opts.answers;
    this.countAsks(chat);
    if (!hasCli) return;
    writeSession(chat.id, { type: "control_response", response: { subtype: "success", request_id: ask.requestId, response } }).catch((err) =>
      tool.ask && ((tool.ask.state = "cancelled"), console.warn(err)),
    );
  }

  // ---------- Checkpoints ----------

  /** What restoring files to before `msg` would change. */
  async previewRestore(chat: Chat, msg: Message): Promise<{ canRewind: boolean; files: string[]; insertions: number; deletions: number; error?: string }> {
    if (!hasCli) return { canRewind: true, files: ["src/lib/theme.rs", "src/App.svelte"], insertions: 24, deletions: 6 };
    if (!msg.uuid) return { canRewind: false, files: [], insertions: 0, deletions: 0, error: "This message was sent before checkpoints existed." };
    try {
      const live = await this.ensure(chat, { plain: true });
      const r = await this.control(live, "rewind_files", { user_message_id: msg.uuid, dry_run: true });
      return { canRewind: !!r.canRewind, files: r.filesChanged ?? [], insertions: r.insertions ?? 0, deletions: r.deletions ?? 0, error: r.error };
    } catch (err) {
      return { canRewind: false, files: [], insertions: 0, deletions: 0, error: String(err).replace(/^Error: /, "") };
    }
  }

  /** Puts files and/or the conversation back to how they were before `msg`. */
  async restore(chat: Chat, msg: Message, what: { code: boolean; chat: boolean }) {
    if (this.running[chat.id]) throw new Error("Wait for Claude to finish first.");
    if (what.code && hasCli) {
      const live = await this.ensure(chat, { plain: true });
      const r = await this.control(live, "rewind_files", { user_message_id: msg.uuid });
      if (r?.error) throw new Error(r.error);
    }
    if (what.chat) {
      const i = chat.messages.indexOf(msg);
      if (i < 0) return;
      const before = chat.messages.slice(0, i).reverse().find((m) => m.role === "assistant" && m.tail);
      if (before) chat.forkAt = before.tail;
      else {
        chat.sessionId = null;
        chat.forkAt = null;
      }
      chat.messages.splice(i);
      chat.ctx = null;
      this.prefill = textOf(msg);
      await this.close(chat.id); // the next message starts the copy
    }
    this.save();
  }

  /** Earlier points can't be resumed once the conversation was compacted. */
  canRewindChat(chat: Chat, msg: Message) {
    const i = chat.messages.indexOf(msg);
    let lastCompact = -1;
    chat.messages.forEach((m, k) => m.parts.some((p) => p.kind === "compact") && (lastCompact = k));
    return i > lastCompact;
  }

  // ---------- Browser preview ----------

  private async preview(chat: Chat, user: Message) {
    const modelName = MODELS.find((m) => m.id === this.modelOf(chat))!.name;
    const msg: Message = { id: uid(), role: "assistant", parts: [] };
    chat.messages.push(msg);
    const proxied = chat.messages[chat.messages.length - 1];
    this.running[chat.id] = true;
    // Dev: replay a recorded CLI run through the real event folding.
    const r = import.meta.env.DEV ? await fetch("/__dev/replay").catch(() => null) : null;
    if (r?.ok) {
      const events = (await r.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
      const turn = new Turn(chat, proxied, modelName, user);
      for (const e of events) {
        turn.handle(e);
        await new Promise((res) => setTimeout(res, e.type === "stream_event" ? 15 : 120));
      }
      turn.handle({ type: "nunchaku_exit", code: 0, stderr: "" });
      delete this.running[chat.id];
      return;
    }
    setTimeout(() => {
      proxied.parts.push({ kind: "text", text: "This is the browser preview, so there's no Claude here. Open the desktop app to chat with your account." });
      proxied.meta = `${modelName} · preview`;
      delete this.running[chat.id];
    }, 900);
  }
}

type ToolPart = Extract<Part, { kind: "tool" }>;

/** Finds a tool call anywhere in the chat, newest first. */
function findTool(chat: Chat, id: string | undefined): ToolPart | undefined {
  if (!id) return undefined;
  for (let i = chat.messages.length - 1; i >= 0; i--) {
    const t = chat.messages[i].parts.find((p) => p.kind === "tool" && p.id === id);
    if (t) return t as ToolPart;
  }
  return undefined;
}

/** Folds a sub-agent's messages into its Agent/Task row. */
function onSubagent(chat: Chat, e: any) {
  const parent = findTool(chat, e.parent_tool_use_id);
  if (!parent) return;
  if (!parent.children) parent.children = [];
  const kids = parent.children;
  if (e.type === "assistant") {
    for (const b of e.message?.content ?? []) {
      if (b.type === "tool_use") kids.push({ kind: "tool", id: b.id, name: b.name, input: b.input ?? {}, done: false });
      else if (b.type === "text" && b.text?.trim()) kids.push({ kind: "text", text: b.text });
    }
  } else if (e.type === "user") {
    for (const b of e.message?.content ?? []) {
      if (b.type !== "tool_result") continue;
      const t = kids.find((k) => k.kind === "tool" && k.id === b.tool_use_id) as ToolPart | undefined;
      if (t) {
        t.result = resultText(b.content);
        t.isError = !!b.is_error;
        t.done = true;
      }
    }
  }
}

/** Rebuilds a chat from a Claude Code session file (see tools.rs session_read). */
function foldSession(entries: any[]): Message[] {
  const msgs: Message[] = [];
  let cur: Message | null = null;
  const tools = new Map<string, ToolPart>();
  for (const e of entries) {
    const c = e.message?.content;
    if (e.type === "system" && e.subtype === "compact_boundary") {
      cur ??= (msgs.push({ id: uid(), role: "assistant", parts: [] }), msgs[msgs.length - 1]);
      cur.parts.push({ kind: "compact", pre: e.compactMetadata?.preTokens ?? 0, post: 0 });
      continue;
    }
    if (e.type === "user") {
      if (e.isCompactSummary || e.isMeta) continue;
      const text = typeof c === "string" ? c : Array.isArray(c) ? c.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n") : "";
      if (Array.isArray(c) && c.some((b: any) => b.type === "tool_result")) {
        for (const b of c) {
          const t = b.type === "tool_result" && tools.get(b.tool_use_id);
          if (t) {
            t.result = resultText(b.content);
            t.isError = !!b.is_error;
            t.done = true;
          }
        }
        continue;
      }
      const cmd = text.match(/<command-name>([^<]*)<\/command-name>[\s\S]*?(?:<command-args>([^<]*)<\/command-args>)?/);
      const shown = cmd ? `${cmd[1].startsWith("/") ? "" : "/"}${cmd[1]}${cmd[2] ? " " + cmd[2] : ""}` : text.trim().startsWith("<") ? "" : text.trim();
      if (!shown) continue;
      msgs.push({ id: uid(), role: "user", uuid: e.uuid, parts: [{ kind: "text", text: shown }] });
      cur = null;
    } else if (e.type === "assistant") {
      if (!cur) {
        msgs.push({ id: uid(), role: "assistant", parts: [] });
        cur = msgs[msgs.length - 1];
      }
      cur.tail = e.uuid;
      for (const b of Array.isArray(c) ? c : []) {
        if (b.type === "text" && b.text?.trim()) cur.parts.push({ kind: "text", text: b.text });
        else if (b.type === "tool_use") {
          const t: ToolPart = { kind: "tool", id: b.id, name: b.name, input: b.input ?? {}, done: true };
          cur.parts.push(t);
          tools.set(b.id, t);
        }
      }
    }
  }
  return msgs.filter((m) => m.parts.length);
}

function resultText(content: any): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((c) => (c.type === "text" ? c.text : c.type === "image" ? "[image]" : "")).join("\n");
  return content == null ? "" : JSON.stringify(content);
}

/** Folds one turn's stream-json events into a message. */
class Turn {
  blocks = new Map<number, Part>();
  gotResult = false;
  wasStopped = false;
  started = Date.now();
  modelLabel: string;

  constructor(
    private chat: Chat,
    public msg: Message,
    modelName: string,
    public user: Message | null,
  ) {
    this.modelLabel = modelName;
  }

  private push(p: Part): Part {
    this.msg.parts.push(p);
    return this.msg.parts[this.msg.parts.length - 1]; // the reactive proxy
  }

  note(text: string) {
    this.push({ kind: "text", text });
  }

  stopping() {
    this.wasStopped = true;
  }

  /** Another message took over mid-turn: this one is finished as it stands. */
  settle() {
    this.blocks.clear();
  }

  handle(e: any) {
    // Sub-agent traffic stays inside its Task row.
    if (e.parent_tool_use_id) return;
    if (e.uuid && e.type === "assistant") this.msg.tail = e.uuid;

    switch (e.type) {
      case "system":
        if (e.subtype === "init") {
          if (e.session_id && e.session_id !== this.chat.sessionId) this.chat.forkAt = null;
          this.chat.sessionId = e.session_id ?? this.chat.sessionId;
          const m = String(e.model ?? "").match(/(opus|sonnet|haiku)/i);
          if (m) this.modelLabel = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
        } else if (e.subtype === "compact_boundary") {
          const c = e.compact_metadata ?? {};
          this.push({ kind: "compact", pre: c.pre_tokens ?? 0, post: c.post_tokens ?? 0 });
        }
        break;

      case "stream_event": {
        const ev = e.event ?? {};
        if (ev.type === "message_start") this.blocks.clear();
        else if (ev.type === "content_block_start") {
          const b = ev.content_block ?? {};
          if (b.type === "text") this.blocks.set(ev.index, this.push({ kind: "text", text: b.text ?? "" }));
          else if (b.type === "tool_use" && !findTool(this.chat, b.id))
            this.blocks.set(ev.index, this.push({ kind: "tool", id: b.id, name: b.name, input: {}, done: false }));
        } else if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") {
          const p = this.blocks.get(ev.index);
          if (p?.kind === "text") p.text += ev.delta.text;
        }
        break;
      }

      case "assistant":
        for (const b of e.message?.content ?? []) {
          if (b.type !== "tool_use") continue;
          const t = findTool(this.chat, b.id);
          if (t) t.input = b.input ?? {};
          else this.push({ kind: "tool", id: b.id, name: b.name, input: b.input ?? {}, done: false });
        }
        break;

      case "user":
        for (const b of e.message?.content ?? []) {
          if (b.type !== "tool_result") continue;
          const t = findTool(this.chat, b.tool_use_id);
          if (t) {
            t.result = resultText(b.content);
            t.isError = !!b.is_error;
            t.done = true;
          }
        }
        break;

      case "rate_limit_event":
        account.setUsage(e.rate_limit_info);
        break;

      case "result": {
        this.gotResult = true;
        if (e.session_id) this.chat.sessionId = e.session_id;
        const secs = Math.round((e.duration_ms ?? Date.now() - this.started) / 1000);
        const u = e.usage ?? {};
        const used = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
        this.msg.meta = this.wasStopped ? `${this.modelLabel} · stopped` : `${this.modelLabel} · ${secs}s${used ? ` · ${fmtTokens(used)} tokens` : ""}`;
        if (!this.chat.tokens) this.chat.tokens = { input: 0, cached: 0, output: 0 };
        const t = this.chat.tokens;
        t.input += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
        t.cached += u.cache_read_input_tokens ?? 0;
        t.output += u.output_tokens ?? 0;
        if (!this.wasStopped && (e.is_error || (e.subtype && e.subtype !== "success"))) {
          const errs = (e.errors ?? []).join("\n");
          const text = typeof e.result === "string" && e.result ? e.result : errs || "Claude stopped with an error.";
          this.push({ kind: "error", text: /No message found with message\.uuid/.test(text) ? "Couldn't continue from that point: the conversation was compacted after it. Send again to continue from the latest point." : text });
          if (/No message found with message\.uuid/.test(text)) this.chat.forkAt = null;
        }
        // Denials the user didn't make here (the mode or a rule refused them).
        const denied: string[] = (e.permission_denials ?? [])
          .filter((d: any) => !findTool(this.chat, d.tool_use_id)?.ask)
          .map((d: any) => d.tool_name)
          .filter(Boolean);
        if (denied.length) {
          const names = [...new Set(denied)].join(", ");
          this.push({ kind: "note", text: `Not allowed by the permission mode: ${names}.` });
        }
        for (const p of this.msg.parts) if (p.kind === "tool") p.done = true;
        break;
      }

      case "nunchaku_exit":
        for (const p of this.msg.parts) if (p.kind === "tool") p.done = true;
        if (!this.gotResult) {
          if (e.code === null || this.wasStopped) this.msg.meta = `${this.modelLabel} · stopped`;
          else this.push({ kind: "error", text: e.stderr || `Claude Code exited with code ${e.code}.` });
        }
        break;
    }
  }
}

export const store = new Store();
