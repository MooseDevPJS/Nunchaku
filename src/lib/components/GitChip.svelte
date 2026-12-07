<script lang="ts">
  import { GitBranch, ArrowUp, ArrowDown, GitPullRequest, Upload, Sparkles, RefreshCw } from "@lucide/svelte";
  import { store } from "../chats.svelte";
  import { tool, hasCli, inTauri } from "../claude.svelte";
  import { pop, shrink, rise } from "../motion";

  type Git = { branch: string; files: { status: string; path: string }[]; ahead: number; behind: number; upstream: boolean; gh: boolean };

  const cwd = $derived(store.active ? store.cwdOf(store.active) : (store.project?.path ?? null));
  let st = $state<Git | null>(null);
  let open = $state(false);
  let root: HTMLDivElement | undefined = $state();
  let message = $state("");
  let busy = $state<string | null>(null);
  let note = $state<{ ok: boolean; text: string } | null>(null);

  async function refresh() {
    if (!cwd) return (st = null);
    if (!hasCli) {
      st = { branch: "main", files: [{ status: "M", path: "src/App.svelte" }, { status: "??", path: "src/lib/ansi.ts" }], ahead: 1, behind: 0, upstream: true, gh: true };
      return;
    }
    st = await tool<Git | null>("git_status", { cwd }).catch(() => null);
  }
  $effect(() => {
    cwd;
    refresh();
  });
  // Claude may have changed files: look again when it finishes.
  let wasRunning = false;
  $effect(() => {
    const r = !!(store.activeId && store.running[store.activeId]);
    if (wasRunning && !r) refresh();
    wasRunning = r;
  });

  async function act(name: string, run: () => Promise<string | void>, okText: (out: string) => string) {
    busy = name;
    note = null;
    try {
      const out = (await run()) ?? "";
      note = { ok: true, text: okText(out) };
      await refresh();
    } catch (e) {
      const msg = String(e).replace(/^Error: /, "");
      note = {
        ok: false,
        text: /tell me who you are|user\.email|user\.name/i.test(msg)
          ? "Git doesn't know who you are yet. Set it once in a terminal: git config --global user.name \"Your Name\" and git config --global user.email you@example.com"
          : msg,
      };
    } finally {
      busy = null;
    }
  }
  const commit = () =>
    act("commit", () => tool("git_commit", { cwd, message: message.trim() }), () => {
      message = "";
      return "Committed.";
    });
  const push = () => act("push", () => tool("git_push", { cwd }), () => "Pushed.");
  const pr = () =>
    act("pr", () => tool<string>("gh_pr", { cwd }), (url) => {
      if (inTauri && url.startsWith("http")) import("@tauri-apps/plugin-opener").then((o) => o.openUrl(url));
      return url ? `Pull request: ${url}` : "Pull request created.";
    });
  function askClaude() {
    open = false;
    store.send("Look at the uncommitted changes and commit them with a clear, conventional commit message. Don't push.");
  }

  function outside(e: PointerEvent) {
    if (open && root && !root.contains(e.target as Node)) open = false;
  }
  const label = (s: string) => ({ M: "modified", A: "added", D: "deleted", R: "renamed", "??": "new", U: "conflict" })[s] ?? s;
</script>

<svelte:window onpointerdown={outside} onfocus={refresh} onkeydown={(e) => e.key === "Escape" && open && ((open = false), e.stopPropagation())} />

{#if st}
  <div class="wrap" bind:this={root}>
    <button class="chip" class:on={open} onclick={() => ((open = !open), open && refresh())} aria-expanded={open} title="Git: {st.branch}" in:pop={{ y: -4, from: 0.9 }}>
      <GitBranch size={14} strokeWidth={1.7} />
      <span class="br">{st.branch}</span>
      {#if st.files.length}<span class="dirty">{st.files.length}</span>{/if}
      {#if st.ahead}<span class="ab"><ArrowUp size={11} strokeWidth={2} />{st.ahead}</span>{/if}
    </button>

    {#if open}
      <div class="pop" role="dialog" aria-label="Git" in:pop={{ y: -6, from: 0.95 }} out:shrink>
        <div class="phead">
          <span class="pbr"><GitBranch size={14} strokeWidth={1.7} /> {st.branch}</span>
          <span class="sync">
            {#if st.ahead}<span><ArrowUp size={11} strokeWidth={2} />{st.ahead} to push</span>{/if}
            {#if st.behind}<span><ArrowDown size={11} strokeWidth={2} />{st.behind} behind</span>{/if}
          </span>
          <button class="re" onclick={refresh} title="Refresh" aria-label="Refresh"><RefreshCw size={12} strokeWidth={1.8} /></button>
        </div>

        {#if st.files.length}
          <ul class="files">
            {#each st.files.slice(0, 200) as f}
              <li><span class="s s-{f.status === '??' ? 'n' : f.status[0]}" title={label(f.status)}>{f.status === "??" ? "+" : f.status[0]}</span><code>{f.path}</code></li>
            {/each}
          </ul>
          <form class="commit" onsubmit={(e) => (e.preventDefault(), message.trim() && commit())}>
            <input bind:value={message} placeholder="Commit message" aria-label="Commit message" />
            <button class="nk-btn primary" type="submit" disabled={!message.trim() || !!busy}>{busy === "commit" ? "Committing…" : `Commit ${st.files.length}`}</button>
          </form>
          <button class="nk-btn quiet ask" onclick={askClaude} disabled={!!busy}><Sparkles size={13} strokeWidth={1.8} /> Ask Claude to write the commit</button>
        {:else}
          <p class="clean">No uncommitted changes.</p>
        {/if}

        <div class="acts">
          <button class="nk-btn" onclick={push} disabled={!!busy}><Upload size={13} strokeWidth={1.8} /> {busy === "push" ? "Pushing…" : "Push"}</button>
          {#if st.gh}<button class="nk-btn" onclick={pr} disabled={!!busy}><GitPullRequest size={13} strokeWidth={1.8} /> {busy === "pr" ? "Opening…" : "Create pull request"}</button>{/if}
        </div>
        {#if note}<p class="note" class:bad={!note.ok} in:rise={{ y: 3 }}>{note.text}</p>{/if}
      </div>
    {/if}
  </div>
{/if}

<style>
  .wrap {
    position: relative;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    max-width: 240px;
    padding: 0 9px;
    border-radius: var(--r-sm);
    font-size: 12.5px;
    color: var(--text-2);
  }
  .chip:hover,
  .chip.on {
    color: var(--foreground);
    background: var(--press);
  }
  .br {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-code);
    font-size: 12px;
  }
  .dirty {
    min-width: 18px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 11px;
    text-align: center;
    font-variant-numeric: tabular-nums;
    color: var(--yellow);
    background: color-mix(in oklab, var(--yellow) 14%, transparent);
  }
  .ab {
    display: inline-flex;
    align-items: center;
    font-size: 11px;
    color: var(--faint);
  }
  .pop {
    position: absolute;
    top: calc(100% + 8px);
    right: 0;
    z-index: 40;
    width: 380px;
    padding: 12px 14px 14px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 97%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 16px 40px -10px rgb(0 0 0 / 0.6);
    transform-origin: top right;
  }
  .phead {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .pbr {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-code);
    font-size: 12.5px;
    font-weight: 600;
  }
  .sync {
    flex: 1;
    display: flex;
    gap: 8px;
    font-size: 11.5px;
    color: var(--faint);
  }
  .sync span {
    display: inline-flex;
    align-items: center;
    gap: 2px;
  }
  .re {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--faint);
  }
  .re:hover {
    color: var(--foreground);
    background: var(--hover);
  }
  .files {
    max-height: 200px;
    overflow: auto;
    margin: 10px 0;
    padding: 6px 0;
    list-style: none;
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }
  .files li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 2px 0;
    font-size: 12px;
    min-width: 0;
  }
  .files code {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-2);
  }
  .s {
    flex: none;
    width: 14px;
    font-family: var(--font-code);
    font-size: 11px;
    text-align: center;
    color: var(--yellow);
  }
  .s-A,
  .s-n {
    color: var(--green);
  }
  .s-D {
    color: var(--red);
  }
  .commit {
    display: flex;
    gap: 6px;
  }
  .commit input {
    flex: 1;
    min-width: 0;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 50%, transparent);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    font-size: 12.5px;
    outline: none;
  }
  .commit input:focus {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 50%, transparent);
  }
  .ask {
    margin-top: 6px;
    padding-left: 6px;
  }
  .clean {
    margin: 10px 0;
    font-size: 12.5px;
    color: var(--faint);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }
  .note {
    margin: 10px 0 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--green);
    overflow-wrap: anywhere;
    user-select: text;
  }
  .note.bad {
    color: color-mix(in oklab, var(--red) 60%, var(--foreground));
  }
</style>
