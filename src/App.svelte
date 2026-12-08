<script lang="ts">
  import { onMount } from "svelte";
  import { PanelLeft } from "@lucide/svelte";
  import { appearance, applyAppearance } from "./lib/appearance.svelte";
  import { store } from "./lib/chats.svelte";
  import { account } from "./lib/claude.svelte";
  import Sidebar from "./lib/components/Sidebar.svelte";
  import ModelPicker from "./lib/components/ModelPicker.svelte";
  import EmptyState from "./lib/components/EmptyState.svelte";
  import Conversation from "./lib/components/Conversation.svelte";
  import Composer from "./lib/components/Composer.svelte";
  import Settings from "./lib/components/Settings.svelte";
  import Changes from "./lib/components/Changes.svelte";
  import GitChip from "./lib/components/GitChip.svelte";
  import TodoPanel from "./lib/components/TodoPanel.svelte";
  import ProjectSheet from "./lib/components/ProjectSheet.svelte";
  import CommandPalette, { type PaletteAction } from "./lib/components/CommandPalette.svelte";
  import { MODELS, MODES } from "./lib/chats.svelte";
  import { EFFORTS } from "./lib/components/Effort.svelte";
  import { copyText } from "./lib/contextmenu.svelte";
  import { updater } from "./lib/updater.svelte";
  import { Command, GitBranchPlus, SlidersHorizontal, FileDown, Copy as CopyIcon, FoldVertical, Square as StopIcon, RefreshCw, GitCompareArrows as ChangesIcon, Gauge, ShieldCheck, Square, Squircle } from "@lucide/svelte";
  import { EDIT_TOOLS } from "./lib/chats.svelte";
  import { GitCompareArrows } from "@lucide/svelte";
  import { fly } from "svelte/transition";
  import ContextMenu from "./lib/components/ContextMenu.svelte";
  import { menu } from "./lib/contextmenu.svelte";
  import { SquarePen, PanelLeft as PanelIcon, Settings2 } from "@lucide/svelte";
  let paletteOpen = $state(false);
  /** Everything the command palette can do, from wherever you are. */
  const paletteActions = $derived.by((): PaletteAction[] => {
    const chat = store.active;
    const pid = store.project?.id;
    const a: PaletteAction[] = [
      { id: "new", group: "Actions", label: "New chat", shortcut: "Ctrl N", icon: SquarePen, run: () => (store.newChat(), composer?.focus()) },
      ...(pid ? [{ id: "wt", group: "Actions" as const, label: "New chat in a worktree", icon: GitBranchPlus, run: () => (store.newChat(pid, { worktree: true }), composer?.focus()) }] : []),
      { id: "side", group: "Actions", label: sidebarOpen ? "Hide sidebar" : "Show sidebar", shortcut: "Ctrl B", icon: PanelIcon, run: () => setSidebar(!sidebarOpen) },
      { id: "settings", group: "Actions", label: "Settings", shortcut: "Ctrl ,", icon: Settings2, run: () => (settingsOpen = true) },
      ...(pid ? [{ id: "proj", group: "Actions" as const, label: "Project settings", hint: store.project?.name, icon: SlidersHorizontal, run: () => (projectSheet = pid) }] : []),
    ];
    if (chat) {
      a.push(
        { id: "changes", group: "Actions", label: "Show changes", icon: ChangesIcon, run: () => ((projectSheet = null), (changesOpen = true)) },
        { id: "compact", group: "Actions", label: "Compact conversation", icon: FoldVertical, run: () => (store.prefill = "/compact ") },
        { id: "export", group: "Actions", label: "Export chat as Markdown…", icon: FileDown, run: () => store.exportChat(chat) },
        { id: "copy", group: "Actions", label: "Copy chat as Markdown", icon: CopyIcon, run: () => copyText(store.markdown(chat)) },
      );
      if (store.busy) a.push({ id: "stop", group: "Actions", label: "Stop Claude", icon: StopIcon, run: () => store.stop() });
    }
    a.push({ id: "update", group: "Actions", label: "Check for updates", icon: RefreshCw, run: () => ((settingsOpen = true), updater.check()) });
    for (const m of MODELS) a.push({ id: "m:" + m.id, group: "Model", label: `Use ${m.name}`, hint: m.id === store.model ? "current" : m.note, glyph: m.id, run: () => (store.model = m.id) });
    for (const e of EFFORTS) a.push({ id: "e:" + e.id, group: "Effort", label: `Effort: ${e.name}`, hint: e.id === store.effort ? "current" : undefined, icon: Gauge, run: () => (store.effort = e.id) });
    for (const m of MODES) a.push({ id: "p:" + m.id, group: "Permissions", label: `Permissions: ${m.name}`, hint: m.id === store.mode ? "current" : m.note, icon: ShieldCheck, run: () => store.setMode(m.id) });
    a.push(
      { id: "c:r", group: "Look", label: "Rounded corners", hint: appearance.corners === "rounded" ? "current" : undefined, icon: Squircle, run: () => appearance.setCorners("rounded") },
      { id: "c:s", group: "Look", label: "Square corners", hint: appearance.corners === "square" ? "current" : undefined, icon: Square, run: () => appearance.setCorners("square") },
    );
    return a;
  });

  const appMenu = () => [
    { label: "Command palette", icon: Command, shortcut: "Ctrl K", action: () => (paletteOpen = true) },
    { label: "New chat", icon: SquarePen, shortcut: "Ctrl N", disabled: !store.projects.length, action: () => (store.newChat(), composer?.focus()) },
    { label: sidebarOpen ? "Hide sidebar" : "Show sidebar", icon: PanelIcon, shortcut: "Ctrl B", action: () => setSidebar(!sidebarOpen) },
    { label: "Settings", icon: Settings2, shortcut: "Ctrl ,", action: () => (settingsOpen = true) },
  ];

  let sidebarOpen = $state(true);
  let booted = $state(false);
  let settingsOpen = $state(false);
  let changesOpen = $state(false);
  /** Project whose settings sheet is open. */
  let projectSheet = $state<string | null>(null);
  const sheetProject = $derived(store.projects.find((p) => p.id === projectSheet) ?? null);
  /** Files Claude changed in the open chat. */
  const changedFiles = $derived.by(() => {
    const set = new Set<string>();
    for (const m of store.active?.messages ?? [])
      for (const p of m.parts)
        if (p.kind === "tool" && EDIT_TOOLS.has(p.name) && p.done && !p.isError && (!p.ask || p.ask.state === "allowed" || p.ask.state === "always"))
          set.add(p.input?.file_path ?? p.input?.notebook_path ?? "");
    set.delete("");
    return set.size;
  });
  $effect(() => {
    store.activeId;
    changesOpen = false;
  });
  let composer: Composer | undefined = $state();
  const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

  $effect(() => {
    applyAppearance(document.documentElement);
  });

  // Persist chats, debounced so streaming doesn't write on every token.
  let saveTimer: ReturnType<typeof setTimeout>;
  $effect(() => {
    JSON.stringify([store.projects, store.chats, store.defaultModel, store.defaultEffort, store.mode]);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store.save(), 500);
  });

  const canChat = $derived(account.connected && store.projects.length > 0);

  // Sidebar show/hide: the sidebar slides and fades on its own; the panel's
  // left edge glides with it, so both edges stay attached the whole way.
  let toggling = $state(false);
  function setSidebar(open: boolean) {
    if (open === sidebarOpen) return;
    toggling = true;
    sidebarOpen = open;
    setTimeout(() => (toggling = false), 520);
  }

  // Views (empty state ↔ conversation, chat ↔ chat) cross-fade.
  const view = $derived(store.active && store.active.messages.length ? "chat:" + store.active.id : "start:" + (store.activeId ?? store.draftProjectId));

  onMount(() => {
    appearance.load();
    account.refresh();
    import("./lib/updater.svelte").then((m) => m.updater.init());
    // Deep links for previews and screenshots: #new, #settings
    if (location.hash === "#new") store.newChat();
    if (location.hash === "#settings") settingsOpen = true;
    if (import.meta.env.DEV && location.hash === "#replay") {
      store.newChat();
      store.send("There's a bug in calc.py. Fix it and run it.");
    }
    const narrow = window.matchMedia("(max-width: 760px)");
    if (narrow.matches) sidebarOpen = false;
    requestAnimationFrame(() => (booted = true));
    if (inTauri) bench();
    const refresh = () => {
      appearance.refreshLive();
      account.refresh();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  });

  // NK_BENCH=1: toggles the sidebar and settings a few times and prints frame
  // timing to stdout, so animation smoothness can be measured on real hardware.
  async function bench() {
    const { invoke } = await import("@tauri-apps/api/core");
    const mode = await invoke<string | null>("dev_env", { name: "NK_BENCH" });
    if (mode !== "1" && mode !== "themes") return;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await wait(2500);
    // NK_BENCH=themes: switch themes the way a click does, several times.
    if (mode === "themes") {
      settingsOpen = true;
      await wait(1200);
      const cards = [...document.querySelectorAll<HTMLButtonElement>(".sheet .card .pv")];
      await invoke("dev_log", { msg: `themes: ${cards.length} cards` });
      for (let i = 0; i < 8 && cards.length; i++) {
        const b = cards[(i * 3 + 1) % cards.length];
        const r = b.getBoundingClientRect();
        b.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
        await wait(900);
        await invoke("dev_log", { msg: `theme switch ${i + 1} ok` });
      }
      await invoke("dev_log", { msg: "done" });
      return;
    }
    const run = async (label: string, act: () => void) => {
      const gaps: number[] = [];
      let last = performance.now();
      let on = true;
      const tick = (t: number) => {
        gaps.push(t - last);
        last = t;
        if (on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      act();
      await wait(700);
      on = false;
      gaps.shift();
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      const long = gaps.filter((g) => g > 24).length;
      await invoke("dev_log", { msg: `${label}: ${gaps.length} frames, avg ${avg.toFixed(1)}ms, worst ${Math.max(...gaps).toFixed(1)}ms, >24ms: ${long}` });
    };
    for (let i = 0; i < 2; i++) {
      await run("sidebar hide", () => setSidebar(false));
      await run("sidebar show", () => setSidebar(true));
      await run("settings open", () => (settingsOpen = true));
      await run("settings close", () => (settingsOpen = false));
    }
    await invoke("dev_log", { msg: "done" });
  }

  function onKey(e: KeyboardEvent) {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "k") {
      e.preventDefault();
      paletteOpen = !paletteOpen;
    } else if (mod && e.key.toLowerCase() === "n") {
      e.preventDefault();
      store.newChat();
      composer?.focus();
    } else if (mod && e.key.toLowerCase() === "b") {
      e.preventDefault();
      setSidebar(!sidebarOpen);
    } else if (mod && e.key === ",") {
      e.preventDefault();
      settingsOpen = !settingsOpen;
    } else if (e.key === "F2" && store.activeId && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      store.renaming = store.activeId;
    } else if (e.key === "Escape" && settingsOpen) {
      settingsOpen = false;
    } else if (e.key === "Escape" && changesOpen) {
      changesOpen = false;
    } else if (e.key === "Escape" && projectSheet) {
      projectSheet = null;
    }
  }
</script>

<svelte:window onkeydown={onKey} />

{#if !inTauri}
  <!-- Browser preview only: stands in for the desktop behind a transparent window. -->
  <div class="preview-desktop" aria-hidden="true"></div>
{/if}

<div class="window" class:collapsed={!sidebarOpen} class:booted class:toggling use:menu={appMenu} data-menu-fallback>
  <div class="ground" aria-hidden="true"></div>

  <!-- Settings open: any click in the sidebar closes them (and still does its job);
       the account button itself toggles them. -->
  <div
    class="side-wrap"
    class:shown={sidebarOpen}
    inert={!sidebarOpen}
    aria-hidden={!sidebarOpen}
    onpointerdowncapture={(e) => settingsOpen && !(e.target as HTMLElement).closest("[data-settings-toggle]") && (settingsOpen = false)}
  >
    <Sidebar
      shown={sidebarOpen}
      onCollapse={() => setSidebar(false)}
      onSettings={() => (settingsOpen = !settingsOpen)}
      onNew={() => composer?.focus()}
      onProject={(id) => ((changesOpen = false), (projectSheet = projectSheet === id ? null : id))}
    />
  </div>

  <main class="panel">
    <header class="bar" data-tauri-drag-region>
      {#if !sidebarOpen}
        <button class="icon-btn ia-right reveal-btn" onclick={() => setSidebar(true)} aria-label="Show sidebar" title="Show sidebar (Ctrl B)">
          <PanelLeft size={16} strokeWidth={1.6} />
        </button>
      {/if}
      <ModelPicker />
      {#key store.active?.id}
        {#if store.active}
          <span class="title" data-tauri-drag-region>{store.active.title}</span>
        {/if}
      {/key}
      <span class="grow" data-tauri-drag-region></span>
      <GitChip />
      {#if changedFiles}
        <button class="changes-btn" class:on={changesOpen} onclick={() => ((projectSheet = null), (changesOpen = !changesOpen))} aria-expanded={changesOpen} title="Files Claude changed in this chat" in:fly={{ y: -6, duration: 300 }}>
          <GitCompareArrows size={14} strokeWidth={1.7} />
          Changes
          {#key changedFiles}<span class="n">{changedFiles}</span>{/key}
        </button>
      {/if}
    </header>

    {#key view}
      {#if store.active && store.active.messages.length}
        <div class="body view-in">
          <TodoPanel chat={store.active} />
          <Conversation chat={store.active} />
        </div>
        <div class="dock">
          <Composer bind:this={composer} />
        </div>
      {:else}
        <div class="start view-in">
          <EmptyState />
          {#if canChat}<div class="start-composer"><Composer bind:this={composer} /></div>{/if}
        </div>
      {/if}
    {/key}

    {#if sheetProject}
      <div class="changes-layer" transition:fly={{ x: 40, duration: 320, opacity: 0 }}>
        <ProjectSheet project={sheetProject} onClose={() => (projectSheet = null)} />
      </div>
    {/if}

    {#if changesOpen && store.active}
      <div class="changes-layer" transition:fly={{ x: 40, duration: 320, opacity: 0 }}>
        <Changes chat={store.active} onClose={() => (changesOpen = false)} />
      </div>
    {/if}

    <Settings open={settingsOpen} onClose={() => (settingsOpen = false)} />
  </main>
</div>

<ContextMenu />
<CommandPalette bind:open={paletteOpen} actions={paletteActions} />

<style>
  .preview-desktop {
    position: fixed;
    inset: 0;
    background: #111 url("/__omarchy/background") center / cover no-repeat;
  }

  .window {
    --side-w: 252px;
    position: fixed;
    inset: 0;
    isolation: isolate;
    overflow: hidden;
  }

  /* Sidebar never takes part in layout, so hiding it is pure transform. */
  /* The sidebar is a panel too: a very light tint of the panel colour, so
     its text reads over any wallpaper while the picture stays visible. */
  .side-wrap {
    position: absolute;
    left: 8px;
    top: 8px;
    bottom: 8px;
    width: calc(var(--side-w) - 16px);
    border-radius: var(--r-lg);
    background: var(--panel);
    border: 1px solid var(--line);
    box-shadow: inset 0 1px 0 color-mix(in oklab, var(--foreground) 6%, transparent);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transform: translateX(-28px);
    opacity: 0;
    transition:
      transform 0.28s var(--ease-in),
      opacity 0.2s ease,
      filter 0.2s ease;
  }
  .side-wrap.shown {
    transform: none;
    opacity: 1;
    filter: none;
    transition:
      transform 0.5s var(--ease-spring),
      opacity 0.3s ease,
      filter 0.35s ease;
  }
  .side-wrap > :global(*) {
    flex: 1;
  }

  /* Window ground: transparent, solid or user image. */
  .ground {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: color-mix(in oklab, var(--background) var(--window-alpha), transparent);
  }
  :global(html[data-bg="image"]) .ground {
    background: var(--background);
  }
  :global(html[data-bg="image"]) .ground::before,
  :global(html[data-bg="image"]) .ground::after {
    content: "";
    position: absolute;
    inset: 0;
  }
  :global(html[data-bg="image"]) .ground::before {
    background: var(--bg-image) center / cover no-repeat;
    filter: blur(var(--bg-blur));
    inset: calc(var(--bg-blur) * -2);
  }
  :global(html[data-bg="image"]) .ground::after {
    background: var(--background);
    opacity: var(--bg-dim);
  }

  .panel {
    position: absolute;
    top: 8px;
    right: 8px;
    bottom: 8px;
    left: var(--side-w);
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    border-radius: var(--r-lg);
    background: var(--panel);
    isolation: isolate;
    border: 1px solid var(--line);
    box-shadow:
      inset 0 1px 0 color-mix(in oklab, var(--accent) 16%, transparent),
      0 18px 40px -24px rgb(0 0 0 / 0.6);
    overflow: hidden;
    min-width: 0;
  }
  .collapsed .panel {
    left: 8px;
  }
  /* The accent light lives on its own window-wide layer anchored to the
     right edge: when the panel's left edge moves it is only clipped, never
     repainted, which keeps the sidebar animation cheap. */
  .panel::before {
    content: "";
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: calc(100vw - 16px);
    z-index: -1;
    pointer-events: none;
    background:
      radial-gradient(60% 55% at 58% 0%, color-mix(in oklab, var(--accent) 20%, transparent), transparent 72%),
      radial-gradient(40% 40% at 88% 100%, color-mix(in oklab, var(--accent) 8%, transparent), transparent 70%);
    will-change: transform;
  }

  /* First paint: shell settles in quickly, never making anyone wait. */
  .window:not(.booted) .panel {
    opacity: 0;
    transform: scale(0.985);
  }
  .window:not(.booted) .side-wrap {
    opacity: 0;
    transform: translateX(-12px);
  }
  .window.booted .panel {
    transition:
      opacity 0.45s ease,
      transform 0.6s var(--ease-out),
      left 0.46s cubic-bezier(0.22, 1, 0.36, 1);
  }

  .reveal-btn {
    animation: reveal-btn 0.4s var(--ease-spring) backwards;
  }
  @keyframes reveal-btn {
    from {
      opacity: 0;
      transform: translateX(-10px) scale(0.8);
    }
  }
  .title {
    animation: title-in 0.35s var(--ease-out) backwards;
  }
  @keyframes title-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
  .view-in {
    animation: view-in 0.38s var(--ease-out) backwards;
  }
  @keyframes view-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }

  .bar {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 52px;
    padding: 0 14px;
    min-width: 0;
  }
  .grow {
    flex: 1;
    align-self: stretch;
  }
  .changes-btn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 30px;
    padding: 0 8px 0 10px;
    border-radius: var(--r-sm);
    font-size: 12.5px;
    color: var(--text-2);
    white-space: nowrap;
  }
  .changes-btn:hover,
  .changes-btn.on {
    color: var(--foreground);
    background: var(--press);
  }
  .changes-btn .n {
    min-width: 18px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
    text-align: center;
    color: var(--accent);
    background: var(--accent-soft);
    animation: n-pop 0.45s var(--ease-spring);
  }
  @keyframes n-pop {
    from {
      transform: scale(0.5);
      opacity: 0;
    }
  }
  .changes-layer {
    position: absolute;
    inset: 0;
    z-index: 30;
    pointer-events: none;
  }
  .changes-layer > :global(*) {
    pointer-events: auto;
  }
  .title {
    color: var(--faint);
    font-size: 12.5px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .icon-btn {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    transition: background 0.15s, color 0.15s;
  }
  .icon-btn:hover {
    background: var(--hover);
    color: var(--foreground);
  }

  .body {
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .dock {
    padding: 0 24px 22px;
  }

  /* New chat: heading and composer as one centred group, slightly above middle. */
  .start {
    grid-row: 2 / 4;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 36px;
    padding: 0 24px 10vh;
  }
  .start :global(form) {
    width: 100%;
  }
  .start-composer {
    animation: view-in 0.5s var(--ease-out) 0.12s backwards;
  }

  @media (prefers-reduced-motion: reduce) {
    .side-wrap,
    .side-wrap.shown {
      transform: none;
      filter: none;
    }
  }
</style>
