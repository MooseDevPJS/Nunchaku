<script lang="ts">
  import { X, FileText, Sparkles, Download, ArrowRight, LoaderCircle, Check, Plug, Workflow } from "@lucide/svelte";
  import { store, MODELS, relTime, type ModelId, type Project } from "../chats.svelte";
  import { tool, hasCli, mcpStatus, mcpToggle, type McpServer } from "../claude.svelte";
  import Effort, { type EffortId } from "./Effort.svelte";
  import ModelGlyph from "./ModelGlyph.svelte";
  import { rise } from "../motion";

  let { project, onClose }: { project: Project; onClose: () => void } = $props();

  // ---------- Defaults for new chats ----------
  const model = $derived(project.model ?? store.defaultModel);
  let effort = $state<EffortId>("high");
  let savedCue = $state(0);
  $effect.pre(() => {
    effort = project.effort ?? store.defaultEffort;
  });
  $effect(() => {
    if (effort !== (project.effort ?? store.defaultEffort)) setDefaults({ effort });
  });
  function setDefaults(d: { model?: ModelId; effort?: EffortId }) {
    store.setProjectDefaults(project.id, d);
    savedCue++;
  }

  // ---------- CLAUDE.md ----------
  const template = () => `# ${project.name}

## Commands
- Build:
- Test:
- Run:

## Code style
-

## Don't touch
-
`;
  let doc = $state<string | null>(null);
  let saved = $state<string | null>(null);
  let loadingDoc = $state(true);
  let docErr = $state<string | null>(null);
  let justSaved = $state(false);
  $effect(() => {
    project.path;
    loadingDoc = true;
    docErr = null;
    (hasCli ? tool<string | null>("instructions_read", { cwd: project.path }) : Promise.resolve("# nunchaku\n\n## Commands\n- Dev: `npm run tauri dev`\n- Check: `npx svelte-check`\n"))
      .then((t) => ((doc = t), (saved = t)))
      .catch((e) => (docErr = String(e)))
      .finally(() => (loadingDoc = false));
  });
  const dirty = $derived(doc !== null && doc !== saved);
  async function saveDoc() {
    if (doc === null) return;
    try {
      if (hasCli) await tool("instructions_write", { cwd: project.path, text: doc });
      saved = doc;
      justSaved = true;
      setTimeout(() => (justSaved = false), 1600);
    } catch (e) {
      docErr = String(e).replace(/^Error: /, "");
    }
  }
  function askClaudeToWrite() {
    onClose();
    store.newChat(project.id);
    store.send("/init");
  }

  // ---------- MCP servers ----------
  let mcp = $state<McpServer[] | null>(null);
  let mcpBusy = $state<string | null>(null);
  let mcpErr = $state<string | null>(null);
  $effect(() => {
    project.path;
    mcp = null;
    mcpStatus(project.path)
      .then((l) => (mcp = l))
      .catch((e) => ((mcp = []), (mcpErr = String(e).replace(/^Error: /, ""))));
  });
  async function toggleMcp(m: McpServer) {
    mcpBusy = m.name;
    mcpErr = null;
    try {
      mcp = await mcpToggle(project.path, m.name, m.status === "disabled");
    } catch (e) {
      mcpErr = String(e).replace(/^Error: /, "");
    } finally {
      mcpBusy = null;
    }
  }
  const mcpLabel = (s: string) => ({ connected: "Connected", pending: "Starts with the chat", failed: "Failed to start", "needs-auth": "Needs sign-in", disabled: "Off" })[s] ?? s;

  // ---------- After-edit command ----------
  let hook = $state("");
  $effect.pre(() => {
    hook = project.afterEdit ?? "";
  });
  function saveHook() {
    const v = hook.trim();
    if (v === (project.afterEdit ?? "")) return;
    project.afterEdit = v || undefined;
    store.save();
    savedCue++;
  }

  // ---------- Sessions started in a terminal ----------
  type Sess = { id: string; title: string; prompts: number; updatedAt: number };
  let sessions = $state<Sess[] | null>(null);
  let importing = $state<string | null>(null);
  $effect(() => {
    project.path;
    sessions = null;
    (hasCli ? tool<Sess[]>("sessions_list", { cwd: project.path }) : Promise.resolve([{ id: "x1", title: "Fix the flaky login test", prompts: 6, updatedAt: Date.now() - 3 * 86400_000 }]))
      .then((l) => (sessions = l))
      .catch(() => (sessions = []));
  });
  const known = $derived(new Set(store.chats.map((c) => c.sessionId).filter(Boolean)));
  async function importOne(s: Sess) {
    importing = s.id;
    try {
      await store.importSession(project.id, s.id, s.title);
      onClose();
    } finally {
      importing = null;
    }
  }
</script>

<aside class="sheet" aria-label="{project.name} settings">
  <header>
    <div class="ttl">
      <h2>{project.name}</h2>
      <p class="path" title={project.path}>{project.path}</p>
    </div>
    <button class="x" onclick={onClose} aria-label="Close" title="Close (Esc)"><X size={15} strokeWidth={1.8} /></button>
  </header>

  <div class="body">
    <section in:rise={{ delay: 0 }}>
      <h3>New chats start with {#key savedCue}{#if savedCue}<span class="ok cue" in:rise={{ y: 3 }}><Check size={12} strokeWidth={2} /> Saved</span>{/if}{/key}</h3>
      <p class="sub">Each chat remembers its own model and effort; change them from the chat any time.</p>
      <div class="seg" role="radiogroup" aria-label="Default model">
        {#each MODELS as m}
          <button role="radio" aria-checked={model === m.id} class:on={model === m.id} onclick={() => setDefaults({ model: m.id as ModelId })}>
            <span class="mn"><ModelGlyph model={m.id} size={14} />{m.name}</span><span class="mt">{m.note}</span>
          </button>
        {/each}
      </div>
      <div class="eff">
        <Effort bind:value={effort} defaultId={store.defaultEffort} />
      </div>
    </section>

    <section in:rise={{ delay: 50 }}>
      <h3><FileText size={14} strokeWidth={1.7} /> Instructions for Claude</h3>
      <p class="sub">CLAUDE.md in the project folder. Claude reads it at the start of every chat: commands, conventions, what to leave alone.</p>
      {#if loadingDoc}
        <p class="muted"><span class="spin"><LoaderCircle size={13} strokeWidth={1.8} /></span> Reading…</p>
      {:else if doc === null}
        <div class="empty">
          <p>This project has no CLAUDE.md yet.</p>
          <div class="acts">
            <button class="nk-btn primary" onclick={askClaudeToWrite}><Sparkles size={13} strokeWidth={1.8} /> Let Claude write it</button>
            <button class="nk-btn" onclick={() => (doc = template())}>Start from a template</button>
          </div>
        </div>
      {:else}
        <textarea class="doc" bind:value={doc} spellcheck="false" aria-label="CLAUDE.md" onkeydown={(e) => (e.ctrlKey || e.metaKey) && e.key === "s" && (e.preventDefault(), saveDoc())}></textarea>
        <div class="acts">
          <button class="nk-btn primary" disabled={!dirty} onclick={saveDoc}>{saved === null ? "Create CLAUDE.md" : "Save"}</button>
          {#if dirty}<button class="nk-btn quiet" onclick={() => (doc = saved)}>Discard changes</button>{/if}
          {#if justSaved}<span class="ok" in:rise={{ y: 3 }}><Check size={13} strokeWidth={2} /> Saved</span>{/if}
        </div>
      {/if}
      {#if docErr}<p class="err">{docErr}</p>{/if}
    </section>

    <section in:rise={{ delay: 75 }}>
      <h3><Workflow size={14} strokeWidth={1.7} /> After Claude edits files</h3>
      <p class="sub">A command to run when a reply changed files, like a formatter or the tests. Its output shows in the chat and goes to Claude with your next message.</p>
      <input class="hook" bind:value={hook} placeholder="npm run lint -- --fix" spellcheck="false" aria-label="Command after edits" onblur={saveHook} onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
    </section>

    <section in:rise={{ delay: 90 }}>
      <h3><Plug size={14} strokeWidth={1.7} /> MCP servers</h3>
      <p class="sub">Tools Claude Code loads in this folder. Turning one off saves context on every message.</p>
      {#if mcp === null}
        <p class="muted"><span class="spin"><LoaderCircle size={13} strokeWidth={1.8} /></span> Checking…</p>
      {:else if !mcp.length}
        <p class="muted">None for this folder.</p>
      {:else}
        <ul class="mcp">
          {#each mcp as m (m.name)}
            <li>
              <span class="dot s-{m.status}"></span>
              <span class="st">
                <span class="stitle">{m.name}</span>
                <span class="smeta">{mcpLabel(m.status)}{m.scope ? ` · ${m.scope}` : ""}{m.transport ? ` · ${m.transport}` : ""}</span>
              </span>
              <button class="switch" class:on={m.status !== "disabled"} role="switch" aria-checked={m.status !== "disabled"} aria-label="{m.name} on" disabled={mcpBusy === m.name} onclick={() => toggleMcp(m)}><i></i></button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if mcpErr}<p class="err">{mcpErr}</p>{/if}
    </section>

    <section in:rise={{ delay: 100 }}>
      <h3><Download size={14} strokeWidth={1.7} /> Sessions from the terminal</h3>
      <p class="sub">Conversations you had with <code>claude</code> in this folder. Bring one here to keep going.</p>
      {#if sessions === null}
        <p class="muted"><span class="spin"><LoaderCircle size={13} strokeWidth={1.8} /></span> Looking…</p>
      {:else if !sessions.length}
        <p class="muted">None found for this folder.</p>
      {:else}
        <ul class="sess">
          {#each sessions as s (s.id)}
            <li>
              <span class="st">
                <span class="stitle" title={s.title}>{s.title}</span>
                <span class="smeta">{relTime(s.updatedAt)} · {s.prompts} {s.prompts === 1 ? "message" : "messages"}</span>
              </span>
              {#if known.has(s.id)}
                <button class="nk-btn quiet" onclick={() => importOne(s)}>Open <ArrowRight size={12} strokeWidth={1.8} /></button>
              {:else}
                <button class="nk-btn" disabled={!!importing} onclick={() => importOne(s)}>{importing === s.id ? "Importing…" : "Continue here"}</button>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  </div>
</aside>

<style>
  .sheet {
    position: absolute;
    top: 8px;
    right: 8px;
    bottom: 8px;
    width: min(480px, calc(100% - 16px));
    display: flex;
    flex-direction: column;
    border-radius: var(--r-lg);
    background: color-mix(in oklab, var(--surface) 97%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      -18px 0 50px -24px rgb(0 0 0 / 0.7);
    overflow: hidden;
  }
  header {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 18px 14px 14px 20px;
    border-bottom: 1px solid var(--line);
  }
  .ttl {
    flex: 1;
    min-width: 0;
  }
  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .path {
    margin: 3px 0 0;
    font-family: var(--font-code);
    font-size: 11.5px;
    color: var(--faint);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .x {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: var(--r-sm);
    color: var(--faint);
  }
  .x:hover {
    color: var(--foreground);
    background: var(--hover);
  }
  .body {
    flex: 1;
    overflow-y: auto;
    padding: 6px 20px 24px;
  }
  section {
    padding: 18px 0 20px;
  }
  section + section {
    border-top: 1px solid var(--line);
  }
  h3 {
    display: flex;
    align-items: center;
    gap: 7px;
    margin: 0 0 4px;
    font-size: 13px;
    font-weight: 600;
  }
  .sub {
    margin: 0 0 12px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-2);
  }
  .seg {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  .seg button {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    padding: 9px 11px;
    border-radius: var(--r-sm);
    text-align: left;
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .seg button:hover {
    background: var(--hover);
  }
  .seg button.on {
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 55%, transparent);
  }
  .mn {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    font-weight: 500;
  }
  .mt {
    font-size: 11.5px;
    color: var(--faint);
  }
  .eff :global(.effort) {
    width: 100%;
  }
  .eff {
    margin-top: 10px;
    border-radius: var(--r-md);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .doc {
    display: block;
    width: 100%;
    min-height: 220px;
    max-height: 46vh;
    padding: 12px 14px;
    resize: vertical;
    border: 0;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 55%, transparent);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    font-family: var(--font-code);
    font-size: 12.5px;
    line-height: 1.6;
    outline: none;
    caret-color: var(--accent);
  }
  .doc:focus {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 50%, transparent);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-top: 10px;
  }
  .empty p {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-2);
  }
  .ok {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--green);
  }
  .cue {
    margin-left: auto;
    font-weight: 400;
    animation: cue-out 0.4s ease 1.6s forwards;
  }
  @keyframes cue-out {
    to {
      opacity: 0;
    }
  }
  .muted {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0;
    font-size: 12.5px;
    color: var(--faint);
  }
  .err {
    margin: 8px 0 0;
    font-size: 12px;
    color: color-mix(in oklab, var(--red) 60%, var(--foreground));
  }
  .hook {
    display: block;
    width: 100%;
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 55%, transparent);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    font-family: var(--font-code);
    font-size: 12.5px;
    outline: none;
  }
  .hook:focus {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 50%, transparent);
  }
  .mcp {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .mcp li {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 0;
  }
  .mcp li + li {
    border-top: 1px solid var(--line);
  }
  .dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--faint);
  }
  .dot.s-connected {
    background: var(--green);
  }
  .dot.s-pending,
  .dot.s-needs-auth {
    background: var(--yellow);
  }
  .dot.s-failed {
    background: var(--red);
  }
  .dot.s-disabled {
    background: transparent;
    box-shadow: inset 0 0 0 1.5px var(--faint);
  }
  /* On/off switch: a track with a knob that slides. */
  .switch {
    position: relative;
    flex: none;
    width: 36px;
    height: 22px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--foreground) 14%, transparent);
    transition: background 0.2s;
  }
  .switch.on {
    background: var(--accent);
  }
  .switch i {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--foreground);
    transition: transform 0.3s var(--ease-out);
  }
  .switch.on i {
    transform: translateX(14px);
    background: var(--background);
  }
  .switch:disabled {
    opacity: 0.5;
  }
  .sess {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .sess li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 0;
  }
  .sess li + li {
    border-top: 1px solid var(--line);
  }
  .st {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .stitle {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }
  .smeta {
    font-size: 11.5px;
    color: var(--faint);
  }
  code {
    font-size: 0.92em;
  }
  .spin {
    display: inline-grid;
    color: var(--accent);
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
