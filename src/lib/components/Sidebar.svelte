<script lang="ts">
  import { updater } from "../updater.svelte";
  import { ArrowDownToLine, RotateCw } from "@lucide/svelte";
  import { PanelLeft, SquarePen, ChevronRight, Folder, FolderPlus, Plus, X, Settings2, LogIn } from "@lucide/svelte";
  import { store, relTime } from "../chats.svelte";
  import { account, pickFolder } from "../claude.svelte";
  import Logo from "./Logo.svelte";
  import { row } from "../motion";
  import { menu, copyText } from "../contextmenu.svelte";
  import { MessageSquare, Pencil, Copy, Trash2, FolderOpen, SquarePen as NewIcon, FolderMinus, SlidersHorizontal, GitBranchPlus, Download, FileDown } from "@lucide/svelte";
  import { inTauri } from "../claude.svelte";

  async function reveal(path: string) {
    if (!inTauri) return;
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path).catch(() => {});
  }
  function chatMenu(c: { id: string; title: string }) {
    return () => [
      { label: "Open", icon: MessageSquare, action: () => (store.activeId = c.id) },
      { label: "Rename", icon: Pencil, shortcut: "F2", action: () => (store.renaming = c.id) },
      { label: "Copy title", icon: Copy, action: () => copyText(c.title) },
      { label: "Export as Markdown…", icon: FileDown, action: () => { const chat = store.chats.find((x) => x.id === c.id); if (chat) store.exportChat(chat); } },
      "sep" as const,
      { label: "Delete chat", icon: Trash2, danger: true, action: () => store.removeChat(c.id) },
    ];
  }
  function projectMenu(p: { id: string; name: string; path: string }) {
    return () => [
      { label: "New chat here", icon: NewIcon, action: () => newChat(p.id) },
      { label: "New chat in a worktree", icon: GitBranchPlus, action: () => (store.newChat(p.id, { worktree: true }), onNew()) },
      { label: "Project settings…", icon: SlidersHorizontal, action: () => onProject(p.id) },
      { label: "Continue a terminal session…", icon: Download, action: () => onProject(p.id) },
      { label: "Show in file manager", icon: FolderOpen, disabled: !inTauri, action: () => reveal(p.path) },
      { label: "Copy path", icon: Copy, action: () => copyText(p.path) },
      "sep" as const,
      { label: "Remove project", icon: FolderMinus, danger: true, action: () => removeProject(p.id, p.name) },
    ];
  }
  import { flip } from "svelte/animate";
  import { tick } from "svelte";

  let {
    shown = true,
    onCollapse,
    onSettings,
    onNew,
    onProject,
  }: { shown?: boolean; onCollapse: () => void; onSettings: () => void; onNew: () => void; onProject: (id: string) => void } = $props();

  // A single highlight glides between chats instead of each row lighting up.
  let tree: HTMLElement;
  let hl = $state<{ y: number; h: number; x: number; w: number } | null>(null);
  let hlHidden = $state(false);
  async function placeHighlight() {
    await tick();
    const el = tree?.querySelector<HTMLElement>(`[data-chat="${store.activeId}"]`);
    if (!el) return (hl = null);
    // Chat tucked inside a collapsed project: fade the highlight out in place.
    hlHidden = !!el.closest(".fold:not(.open)");
    if (hlHidden) return;
    // Layout offsets, not bounding boxes: transforms mid-animation must not move it.
    let x = 0;
    let y = 0;
    let n: HTMLElement | null = el;
    while (n && n !== tree) {
      x += n.offsetLeft;
      y += n.offsetTop;
      n = n.offsetParent as HTMLElement | null;
    }
    const next = { y, h: el.offsetHeight, x, w: el.offsetWidth };
    if (!hl || hl.x !== next.x || hl.y !== next.y || hl.w !== next.w || hl.h !== next.h) hl = next;
  }
  $effect(() => {
    store.activeId;
    store.chats.length;
    JSON.stringify(closed);
    placeHighlight();
  });

  let closed = $state<Record<string, boolean>>({});

  function newChat(projectId?: string) {
    store.newChat(projectId);
    onNew();
  }

  async function addProject() {
    const p = await pickFolder();
    if (p) store.addProject(p);
  }

  function removeProject(id: string, name: string) {
    if (confirm(`Remove ${name} from Nunchaku? Its chats are removed from the app; files on disk are untouched.`)) store.removeProject(id);
  }

  const s = $derived(account.status);
  const initial = $derived((s?.email ?? "?").slice(0, 1).toUpperCase());
</script>

<aside class="side" class:shown>
  <div class="brand" data-tauri-drag-region>
    <span class="mark"><Logo variant="mark" /></span>
    <span class="name" data-tauri-drag-region>Nunchaku</span>
    <button class="icon ia-left" onclick={onCollapse} aria-label="Hide sidebar" title="Hide sidebar (Ctrl B)">
      <PanelLeft size={16} strokeWidth={1.6} />
    </button>
  </div>

  <button class="new ia-tilt" style="--i: 1" onclick={() => newChat()} disabled={!store.projects.length}>
    <SquarePen size={15} strokeWidth={1.7} />
    <span>New chat</span>
    <kbd>Ctrl N</kbd>
  </button>

  <nav class="tree" aria-label="Projects" bind:this={tree} ontransitionend={(e) => (e as TransitionEvent).propertyName === "grid-template-rows" && placeHighlight()}>
    {#if hl}<span class="hl" class:gone={hlHidden} style="transform: translate({hl.x}px, {hl.y}px); width: {hl.w}px; height: {hl.h}px"></span>{/if}
    <div class="heading" style="--i: 2">
      <span>Projects</span>
      <button class="icon small ia-pop" onclick={addProject} aria-label="Add project" title="Add project folder">
        <FolderPlus size={14} strokeWidth={1.6} />
      </button>
    </div>

    {#each store.projects as p, pi (p.id)}
      {@const open = !closed[p.id]}
      <div class="project" style="--i: {3 + pi}" transition:row animate:flip={{ duration: 300 }}>
        <div class="prow" use:menu={projectMenu(p)}>
          <button class="pbtn" class:holds={!open && store.active?.projectId === p.id} onclick={() => (closed[p.id] = open)} aria-expanded={open} title={p.path}>
            <span class="chev" class:open><ChevronRight size={13} strokeWidth={1.8} /></span>
            <Folder size={14} strokeWidth={1.6} />
            <span class="pname">{p.name}</span>
          </button>
          <span class="actions">
            <button class="icon small ia-rotate" onclick={() => onProject(p.id)} aria-label="{p.name} settings" title="Project settings: defaults, CLAUDE.md, terminal sessions">
              <SlidersHorizontal size={13} strokeWidth={1.7} />
            </button>
            <button class="icon small ia-plus" onclick={() => newChat(p.id)} aria-label="New chat in {p.name}" title="New chat in {p.name}">
              <Plus size={14} strokeWidth={1.7} />
            </button>
          </span>
        </div>

        <div class="fold" class:open>
          <ul>
            {#each store.chatsFor(p.id) as c (c.id)}
              <li class="crow" transition:row animate:flip={{ duration: 320 }} use:menu={chatMenu(c)}>
                {#if store.renaming === c.id}
                  <!-- svelte-ignore a11y_autofocus -->
                  <input
                    class="rename"
                    value={c.title}
                    autofocus
                    onfocus={(e) => e.currentTarget.select()}
                    onblur={(e) => (store.renameChat(c.id, e.currentTarget.value), (store.renaming = null))}
                    onkeydown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") store.renaming = null;
                    }}
                  />
                {:else}
                <button class="chat" data-chat={c.id} class:current={store.activeId === c.id} onclick={() => (store.activeId = c.id)} ondblclick={() => (store.renaming = c.id)}>
                  {#if store.asking[c.id]}<span class="live asks" title="Waiting for your approval"></span>
                  {:else if store.running[c.id]}<span class="live" title="Working"></span>{/if}
                  <span class="ctitle">{c.title}</span>
                  <span class="when">{relTime(c.updatedAt)}</span>
                </button>
                <button class="icon small del ia-shake" onclick={() => store.removeChat(c.id)} aria-label="Delete chat" title="Delete chat">
                  <X size={13} strokeWidth={1.7} />
                </button>
                {/if}
              </li>
            {:else}
              <li class="none">No chats yet</li>
            {/each}
          </ul>
        </div>
      </div>
    {:else}
      <button class="add ia-open" onclick={addProject}>
        <FolderPlus size={14} strokeWidth={1.6} /> Add a project folder
      </button>
    {/each}
  </nav>

  {#if updater.phase === "available" || updater.phase === "downloading" || updater.phase === "ready"}
    <button
      class="update"
      class:busy={updater.phase === "downloading"}
      style="--p: {updater.progress * 100}%"
      onclick={() => (updater.phase === "ready" ? updater.restart() : updater.phase === "available" && updater.install())}
      title={updater.notes ?? ""}
      transition:row
    >
      {#if updater.phase === "ready"}<RotateCw size={14} strokeWidth={1.8} /> Restart to update
      {:else if updater.phase === "downloading"}<ArrowDownToLine size={14} strokeWidth={1.8} /> Downloading {Math.round(updater.progress * 100)}%
      {:else}<ArrowDownToLine size={14} strokeWidth={1.8} /> Update to {updater.version}{/if}
    </button>
  {/if}

  <div class="foot" style="--i: 8">
    {#if account.connected && s}
      <button class="acct ia-rotate" data-settings-toggle onclick={onSettings} title="Account and settings (Ctrl ,)">
        <span class="avatar">{initial}</span>
        <span class="who">
          <span class="email">{s.email ?? "Signed in"}</span>
          <span class="plan">Claude {s.plan ?? ""}</span>
        </span>
        <Settings2 size={15} strokeWidth={1.6} />
      </button>
    {:else}
      <button class="acct connect" data-settings-toggle onclick={() => (s?.installed ? account.login() : onSettings())}>
        <LogIn size={15} strokeWidth={1.7} />
        <span class="who"><span class="email">{account.waitingForLogin ? "Waiting for sign-in…" : "Connect Claude"}</span></span>
      </button>
      <button class="icon ia-rotate" data-settings-toggle onclick={onSettings} aria-label="Settings" title="Settings (Ctrl ,)">
        <Settings2 size={15} strokeWidth={1.6} />
      </button>
    {/if}
  </div>
</aside>

<style>
  /* Rows cascade in whenever the sidebar is shown. */
  .side.shown > :global(*),
  .side.shown .heading,
  .side.shown .project {
    animation: cascade 0.5s var(--ease-out) backwards;
    animation-delay: calc(var(--i, 0) * 35ms + 60ms);
  }
  @keyframes cascade {
    from {
      opacity: 0;
      transform: translateX(-14px);
    }
  }

  .side {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 6px 8px 8px 8px;
    gap: 6px;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 42px;
    padding: 0 4px 0 6px;
  }
  .mark {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
  }
  .name {
    flex: 1;
    font-size: 14.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .icon {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: var(--r-sm);
    color: var(--faint);
    flex: none;
    transition: background 0.15s, color 0.15s, opacity 0.15s;
  }
  .icon.small {
    width: 24px;
    height: 24px;
  }
  .icon:hover {
    color: var(--foreground);
    background: var(--hover);
  }

  .new {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 36px;
    margin: 6px 0 10px;
    padding: 0 10px;
    border-radius: var(--r-sm);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
    color: var(--foreground);
    font-weight: 500;
    transition: background 0.15s;
  }
  .new:hover:not(:disabled) {
    background: var(--press);
  }
  .new:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .new span {
    flex: 1;
    text-align: left;
  }
  kbd {
    font-size: 11px;
    color: var(--faint);
    letter-spacing: 0.02em;
  }

  .tree {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    margin: 0 -4px;
    padding: 0 4px;
  }

  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 2px 6px 8px;
    color: var(--faint);
    font-size: 12px;
  }

  .add {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 34px;
    padding: 0 10px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    box-shadow: inset 0 0 0 1px var(--line);
    border: 1px dashed transparent;
  }
  .add:hover {
    background: var(--hover);
    color: var(--foreground);
  }

  .project + .project {
    margin-top: 4px;
  }
  .prow {
    position: relative;
    display: flex;
    align-items: center;
  }
  .pbtn {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 7px;
    height: 32px;
    padding: 0 8px 0 4px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    min-width: 0;
    transition: background 0.15s, color 0.15s;
  }
  .pbtn:hover {
    background: var(--hover);
    color: var(--foreground);
  }
  /* A folded project that holds the open chat keeps a quiet marker. */
  .pbtn.holds {
    background: var(--selection);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .chev {
    display: grid;
    place-items: center;
    color: var(--faint);
    transition: transform 0.2s var(--ease-out);
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .chev {
    transition: transform 0.35s var(--ease-spring);
  }
  .pname {
    font-weight: 500;
    color: var(--foreground);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .actions {
    position: absolute;
    right: 4px;
    display: flex;
    gap: 2px;
    opacity: 0;
    transition: opacity 0.15s;
  }
  .prow:hover .actions,
  .actions:focus-within {
    opacity: 1;
  }

  /* Expanding a project animates its real height (grid 0fr → 1fr). */
  .fold {
    display: grid;
    grid-template-rows: 0fr;
    opacity: 0;
    transition:
      grid-template-rows 0.34s var(--ease-out),
      opacity 0.22s ease;
  }
  .fold.open {
    grid-template-rows: 1fr;
    opacity: 1;
  }
  .fold > ul {
    min-height: 0;
    overflow: hidden;
  }
  .fold:not(.open) .crow {
    transform: translateY(-6px);
  }
  .crow {
    transition: transform 0.34s var(--ease-out);
  }
  ul {
    list-style: none;
    margin: 2px 0 6px;
    padding: 0 0 0 22px;
  }

  .hl {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 0;
    border-radius: var(--r-sm);
    background: var(--selection);
    box-shadow: inset 0 0 0 1px var(--line);
    pointer-events: none;
    transition:
      transform 0.42s var(--ease-spring),
      height 0.3s var(--ease-out),
      width 0.3s var(--ease-out),
      opacity 0.2s ease;
  }
  .hl.gone {
    opacity: 0;
  }
  .crow {
    position: relative;
  }
  .chat {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    text-align: left;
    transition: background 0.15s, color 0.15s;
  }
  .chat:hover {
    background: var(--hover);
    color: var(--foreground);
  }
  .chat {
    position: relative;
    z-index: 1;
  }
  .chat.current {
    color: var(--foreground);
  }
  .chat.current:hover {
    background: transparent;
  }
  .ctitle {
    transition: transform 0.25s var(--ease-out);
  }
  .chat:hover .ctitle {
    transform: translateX(2px);
  }
  .live {
    position: relative;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
    flex: none;
    animation: breathe 1.2s ease-in-out infinite;
  }
  @keyframes breathe {
    50% {
      opacity: 0.3;
    }
  }
  /* Waiting on you: a steady yellow dot with a ring that keeps calling. */
  .live.asks {
    background: var(--yellow);
    animation: none;
  }
  .live.asks::after {
    content: "";
    position: absolute;
    inset: -3px;
    border-radius: 50%;
    border: 1.5px solid var(--yellow);
    animation: call 1.6s var(--ease-out) infinite;
  }
  @keyframes call {
    from {
      transform: scale(0.6);
      opacity: 0.9;
    }
    to {
      transform: scale(1.8);
      opacity: 0;
    }
  }
  .ctitle {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .when {
    font-size: 11px;
    color: var(--faint);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .del {
    z-index: 2;
    position: absolute;
    right: 4px;
    top: 4px;
    opacity: 0;
  }
  .crow:hover .del,
  .del:focus-visible {
    opacity: 1;
  }
  .crow:hover .when {
    visibility: hidden;
  }
  .rename {
    width: 100%;
    height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 55%, transparent);
    outline: none;
    animation: rename-in 0.25s var(--ease-out);
  }
  @keyframes rename-in {
    from {
      box-shadow: inset 0 0 0 1px transparent;
    }
  }
  .none {
    padding: 6px 10px;
    color: var(--faint);
    font-size: 12px;
  }

  .update {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    margin: 0 0 8px;
    padding: 0 12px;
    border-radius: var(--r-sm);
    overflow: hidden;
    font-size: 12.5px;
    color: var(--foreground);
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 40%, transparent);
  }
  .update::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: var(--p);
    background: color-mix(in oklab, var(--accent) 22%, transparent);
    transition: width 0.3s var(--ease-out);
  }
  .update :global(svg) {
    color: var(--accent);
  }
  .update:hover:not(.busy) {
    background: color-mix(in oklab, var(--accent) 22%, transparent);
  }
  .foot {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  .acct {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 8px;
    border-radius: var(--r-sm);
    color: var(--faint);
    text-align: left;
    transition: background 0.15s, color 0.15s;
  }
  .acct:hover {
    background: var(--hover);
    color: var(--foreground);
  }
  .acct.connect {
    height: 36px;
    color: var(--accent);
  }
  .acct:hover .avatar {
    transform: scale(1.08);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--accent) 18%, transparent);
  }
  .avatar {
    transition: transform 0.3s var(--ease-spring), box-shadow 0.3s;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    flex: none;
    font-size: 12px;
    font-weight: 600;
    color: var(--accent);
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 25%, transparent);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.3;
  }
  .email {
    color: var(--foreground);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .connect .email {
    color: var(--accent);
    font-weight: 500;
  }
  .plan {
    font-size: 11px;
    color: var(--faint);
    text-transform: capitalize;
  }
</style>
