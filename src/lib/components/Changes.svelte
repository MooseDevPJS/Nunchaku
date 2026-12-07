<script lang="ts">
  import { X, ChevronRight, RotateCcw, LoaderCircle } from "@lucide/svelte";
  import { store, EDIT_TOOLS, textOf, type Chat, type Message, type Part } from "../chats.svelte";
  import ToolRow from "./ToolRow.svelte";
  import { rise } from "../motion";

  let { chat, onClose }: { chat: Chat; onClose: () => void } = $props();

  type Tool = Extract<Part, { kind: "tool" }>;
  type FileGroup = { path: string; edits: Tool[]; added: number; removed: number };
  type TurnGroup = { user: Message; files: FileGroup[] };

  const count = (s: string | undefined) => (s ? s.split("\n").length : 0);
  function stats(t: Tool) {
    const i = t.input ?? {};
    if (t.name === "Write") return { a: count(i.content), d: 0 };
    if (t.name === "MultiEdit") return (i.edits ?? []).reduce((acc: any, e: any) => ({ a: acc.a + count(e.new_string), d: acc.d + count(e.old_string) }), { a: 0, d: 0 });
    return { a: count(i.new_string), d: count(i.old_string) };
  }
  const rel = (p: string) => {
    const root = store.project?.path?.replace(/[\\/]+$/, "");
    return root && p.startsWith(root + "/") ? p.slice(root.length + 1) : p;
  };

  /** Every file edit in the chat, grouped by the message that led to it. */
  const turns = $derived.by(() => {
    const out: TurnGroup[] = [];
    let cur: TurnGroup | null = null;
    for (const m of chat.messages) {
      if (m.role === "user") {
        cur = { user: m, files: [] };
        out.push(cur);
        continue;
      }
      if (!cur) continue;
      for (const p of m.parts) {
        if (p.kind !== "tool" || !EDIT_TOOLS.has(p.name) || p.isError || !p.done) continue;
        if (p.ask && p.ask.state !== "allowed" && p.ask.state !== "always") continue;
        const path = p.input?.file_path ?? p.input?.notebook_path;
        if (!path) continue;
        let f = cur.files.find((x) => x.path === path);
        if (!f) cur.files.push((f = { path, edits: [], added: 0, removed: 0 }));
        const s = stats(p);
        f.edits.push(p);
        f.added += s.a;
        f.removed += s.d;
      }
    }
    return out.filter((t) => t.files.length);
  });
  const totals = $derived.by(() => {
    const files = new Set<string>();
    let a = 0;
    let d = 0;
    for (const t of turns) for (const f of t.files) (files.add(f.path), (a += f.added), (d += f.removed));
    return { files: files.size, a, d };
  });

  let openFile = $state<string | null>(null);
  let confirm = $state<string | null>(null);
  let busy = $state(false);
  let err = $state<string | null>(null);
  let preview = $state<{ files: string[]; insertions: number; deletions: number } | null>(null);

  async function ask(t: TurnGroup) {
    confirm = t.user.id;
    err = null;
    preview = null;
    const p = await store.previewRestore(chat, t.user);
    if (confirm !== t.user.id) return;
    if (p.error) err = p.error;
    else preview = p;
  }
  async function undo(t: TurnGroup) {
    busy = true;
    err = null;
    try {
      await store.restore(chat, t.user, { code: true, chat: false });
      confirm = null;
    } catch (e) {
      err = String(e).replace(/^Error: /, "");
    } finally {
      busy = false;
    }
  }
  const excerpt = (m: Message) => {
    const t = textOf(m).replace(/\s+/g, " ").trim();
    return t.length > 70 ? t.slice(0, 68) + "…" : t;
  };
</script>

<aside class="changes" aria-label="Changes in this chat">
  <header>
    <div>
      <h2>Changes</h2>
      <p class="sum">
        {totals.files}
        {totals.files === 1 ? "file" : "files"} · <span class="add">+{totals.a}</span> <span class="del">−{totals.d}</span>
      </p>
    </div>
    <button class="x" onclick={onClose} aria-label="Close changes" title="Close (Esc)"><X size={15} strokeWidth={1.8} /></button>
  </header>

  <div class="list">
    {#each turns as t, ti (t.user.id)}
      <section class="turn" in:rise={{ delay: ti * 40 }}>
        <div class="thead">
          <span class="prompt" title={textOf(t.user)}>{excerpt(t.user)}</span>
          <button class="undo" disabled={store.busy || !t.user.uuid} onclick={() => ask(t)} title={t.user.uuid ? "Put files back to before this message" : "Only for messages sent with checkpoints"}>
            <RotateCcw size={12} strokeWidth={1.8} /> Undo
          </button>
        </div>
        {#if confirm === t.user.id}
          <div class="confirm" in:rise={{ y: -4 }}>
            {#if !preview && !err}
              <p><span class="spin"><LoaderCircle size={12} strokeWidth={1.8} /></span> Checking…</p>
            {:else if preview}
              <p>
                Puts {preview.files.length}
                {preview.files.length === 1 ? "file" : "files"} back to how they were before this message
                <span class="add">+{preview.insertions}</span> <span class="del">−{preview.deletions}</span>. Later edits to them are undone too; changes from shell commands stay.
              </p>
            {/if}
            {#if err}<p class="err">{err}</p>{/if}
            <div class="cacts">
              <button class="nk-btn primary" disabled={busy || !preview?.files.length} onclick={() => undo(t)}>Undo changes</button>
              <button class="nk-btn quiet" onclick={() => (confirm = null)}>Cancel</button>
            </div>
          </div>
        {/if}
        {#each t.files as f (f.path)}
          {@const key = t.user.id + f.path}
          <button class="file" class:open={openFile === key} onclick={() => (openFile = openFile === key ? null : key)} aria-expanded={openFile === key}>
            <span class="chev"><ChevronRight size={13} strokeWidth={1.8} /></span>
            <code class="path">{rel(f.path)}</code>
            <span class="st"><span class="add">+{f.added}</span> <span class="del">−{f.removed}</span></span>
          </button>
          {#if openFile === key}
            <div class="edits" in:rise={{ y: -4, duration: 260 }}>
              {#each f.edits as e (e.id)}<ToolRow part={e} />{/each}
            </div>
          {/if}
        {/each}
      </section>
    {:else}
      <p class="none">Claude hasn't changed any files in this chat yet.</p>
    {/each}
  </div>
</aside>

<style>
  .changes {
    position: absolute;
    top: 8px;
    right: 8px;
    bottom: 8px;
    z-index: 30;
    width: min(440px, calc(100% - 16px));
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
    justify-content: space-between;
    padding: 16px 14px 12px 18px;
    border-bottom: 1px solid var(--line);
  }
  h2 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
  }
  .sum {
    margin: 3px 0 0;
    font-size: 12px;
    color: var(--text-2);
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
  .list {
    flex: 1;
    overflow-y: auto;
    padding: 8px 10px 16px;
  }
  .turn {
    padding: 8px 0 10px;
  }
  .turn + .turn {
    border-top: 1px solid var(--line);
  }
  .thead {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 8px 6px;
  }
  .prompt {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
    color: var(--text-2);
  }
  .undo {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 8px;
    border-radius: 6px;
    font-size: 12px;
    color: var(--faint);
  }
  .undo:hover:not(:disabled) {
    color: var(--foreground);
    background: var(--hover);
  }
  .undo:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .confirm {
    margin: 2px 8px 8px;
    padding: 10px 12px;
    border-radius: var(--r-sm);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .confirm p {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    margin: 0 0 8px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-2);
  }
  .confirm .err {
    color: color-mix(in oklab, var(--red) 55%, var(--foreground));
  }
  .cacts {
    display: flex;
    gap: 6px;
  }
  .file {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 32px;
    padding: 0 8px;
    border-radius: var(--r-sm);
    text-align: left;
  }
  .file:hover {
    background: var(--hover);
  }
  .chev {
    display: grid;
    color: var(--faint);
    transition: transform 0.35s var(--ease-spring);
  }
  .file.open .chev {
    transform: rotate(90deg);
  }
  .path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
  }
  .st {
    font-family: var(--font-code);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
  }
  .add {
    color: var(--green);
  }
  .del {
    color: var(--red);
  }
  .edits {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 4px 4px 8px 26px;
  }
  .none {
    margin: 24px 10px;
    color: var(--faint);
    font-size: 12.5px;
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
