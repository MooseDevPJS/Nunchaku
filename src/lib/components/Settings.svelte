<script lang="ts">
  import { updater } from "../updater.svelte";
  import { notify } from "../notify.svelte";
  import { X, RotateCcw, ImagePlus, Type, LogIn, LogOut, RefreshCw, Plus, Copy, Trash2, Check, Monitor, Pencil } from "@lucide/svelte";
  import { account, inTauri } from "../claude.svelte";
  import { appearance, applyAppearance, fileUrl, thumbUrl, TOKENS, type BackgroundMode, type Theme, type Token } from "../appearance.svelte";
  import { slideX, rise, reduced } from "../motion";
  import { menu } from "../contextmenu.svelte";
  import { Paintbrush } from "@lucide/svelte";

  function themeMenu(t: Theme) {
    return (e: MouseEvent) => [
      { label: t.id === appearance.activeId ? "In use" : "Use theme", icon: Check, disabled: t.id === appearance.activeId, action: () => selectTheme(t.id, e) },
      { label: "Customize", icon: Paintbrush, action: () => (appearance.select(t.id), go("look")) },
      { label: "Duplicate", icon: Copy, action: () => appearance.duplicate(t.id) },
      ...(t.kind === "custom"
        ? [
            { label: "Rename", icon: Pencil, action: () => (renaming = t.id) },
            "sep" as const,
            { label: "Delete theme", icon: Trash2, danger: true, action: () => appearance.remove(t.id) },
          ]
        : []),
    ];
  }
  import { flip } from "svelte/animate";
  import { scale } from "svelte/transition";

  let { open, onClose }: { open: boolean; onClose: () => void } = $props();

  type Tab = "themes" | "look" | "account";
  const TABS: Tab[] = ["themes", "look", "account"];
  let tab = $state<Tab>("themes");
  let dir = $state(1);
  function go(t: Tab) {
    dir = TABS.indexOf(t) >= TABS.indexOf(tab) ? 1 : -1;
    tab = t;
  }

  /** Switching theme ripples the new colours out from the click. */
  function selectTheme(id: string, e: MouseEvent) {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (id === appearance.activeId) return;
    if (!doc.startViewTransition || reduced()) return appearance.select(id);
    const x = e.clientX;
    const y = e.clientY;
    const root = document.documentElement;
    root.style.setProperty("--vt-x", `${x}px`);
    root.style.setProperty("--vt-y", `${y}px`);
    root.style.setProperty("--vt-r", `${Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))}px`);
    doc.startViewTransition(() => {
      appearance.select(id);
      applyAppearance(root);
    });
  }
  let renaming = $state<string | null>(null);

  const theme = $derived(appearance.active);
  const st = $derived(account.status);

  const MODES: { id: BackgroundMode; label: string }[] = [
    { id: "transparent", label: "See-through" },
    { id: "solid", label: "Solid" },
    { id: "image", label: "Image" },
  ];

  function readDataUrl(file: File): Promise<string> {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result as string);
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }

  async function pick(kind: "image" | "font"): Promise<{ path: string; name: string } | null> {
    if (inTauri) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const filters = kind === "image" ? [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] : [{ name: "Fonts", extensions: ["ttf", "otf", "woff", "woff2"] }];
      const r = await open({ multiple: false, filters });
      if (typeof r !== "string") return null;
      const stored = await appearance.importFile(r, kind);
      return { path: stored, name: r.split(/[\\/]/).pop() ?? r };
    }
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = kind === "image" ? "image/*" : ".ttf,.otf,.woff,.woff2";
      input.onchange = async () => {
        const f = input.files?.[0];
        resolve(f ? { path: await readDataUrl(f), name: f.name } : null);
      };
      input.click();
    });
  }

  async function chooseImage() {
    const r = await pick("image");
    if (r) appearance.update((t) => ((t.background.image = r.path), (t.background.mode = "image")));
  }
  async function chooseFont(which: "ui" | "code") {
    const r = await pick("font");
    if (!r) return;
    const name = r.name.replace(/\.(ttf|otf|woff2?)$/i, "");
    appearance.update((t) => {
      if (which === "ui") (t.font.uiFile = r.path), (t.font.ui = name);
      else (t.font.codeFile = r.path), (t.font.code = name);
    });
  }
  function setFamily(which: "ui" | "code", v: string) {
    appearance.update((t) => {
      if (which === "ui") (t.font.ui = v), (t.font.uiFile = null);
      else (t.font.code = v), (t.font.codeFile = null);
    });
  }
  function setColor(key: Token, v: string) {
    if (/^#[0-9a-f]{6}$/i.test(v)) appearance.update((t) => (t.colors[key] = v));
  }

  function resets(ts: number | null) {
    if (!ts) return "";
    const d = new Date(ts * 1000);
    const sameDay = d.toDateString() === new Date().toDateString();
    return "resets " + (sameDay ? d.toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString("en", { weekday: "short", hour: "numeric" }));
  }

  function swatches(t: Theme) {
    const p = appearance.palette(t);
    return [p.background, p.surface, p.foreground, p.accent, p.magenta, p.green];
  }
</script>

<div class="scrim" class:open onclick={onClose} aria-hidden="true"></div>

<aside class="sheet" class:open aria-label="Settings" aria-hidden={!open} inert={!open}>
  <header>
    <div class="tabs" role="tablist">
      {#each [["themes", "Themes"], ["look", "Customize"], ["account", "Account"]] as [id, label]}
        <button role="tab" aria-selected={tab === id} class:on={tab === id} onclick={() => go(id as Tab)}>{label}</button>
      {/each}
      <span class="ink" style="--i: {['themes', 'look', 'account'].indexOf(tab)}"></span>
    </div>
    <button class="icon ia-spin" onclick={onClose} aria-label="Close settings"><X size={16} strokeWidth={1.7} /></button>
  </header>

  <div class="content">
    {#key tab}
    <div class="pane" role="tabpanel" aria-label={tab} in:slideX={{ dir }}>
    {#if tab === "themes"}
      <div class="row-head">
        <h3>Your themes</h3>
        <button class="ghost small ia-plus" onclick={() => appearance.create()}><Plus size={14} strokeWidth={1.8} /> New</button>
      </div>
      {#if appearance.forkedFrom}
        <p class="note toast" in:rise out:scale={{ start: 0.96, duration: 150 }}>Saved your changes as a new theme, so {appearance.forkedFrom} stays as it was.</p>
      {/if}
      <div class="grid">
        {#each [appearance.live, ...appearance.custom] as t, ci (t.id)}
          {@const on = t.id === appearance.activeId}
          {@const p = appearance.palette(t)}
          <div class="card" use:menu={themeMenu(t)} class:on animate:flip={{ duration: 320 }} in:scale={{ start: 0.85, duration: 320 }} out:scale={{ start: 0.85, duration: 180 }} style="--i: {ci}">
            <button class="pv no-press" onclick={(e) => selectTheme(t.id, e)} style="--b: {p.background}; --s: {p.surface}; --f: {p.foreground}; --a: {p.accent}; --m: {p.magenta}" aria-label="Use {t.name}">
              {#if t.background.mode === "image" && thumbUrl(t.background.image)}<img src={thumbUrl(t.background.image)} alt="" decoding="async" />{/if}
              <span class="mini"><i></i><i></i><i class="a"></i></span>
              {#if on}<span class="tick"><Check size={12} strokeWidth={2.5} /></span>{/if}
            </button>
            <div class="meta">
              {#if renaming === t.id}
                <!-- svelte-ignore a11y_autofocus -->
                <input class="rename" value={t.name} autofocus onblur={(e) => ((renaming = null), appearance.rename(t.id, e.currentTarget.value))} onkeydown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
              {:else}
                <span class="tname">{#if t.kind === "live"}<Monitor size={12} strokeWidth={1.8} />{/if}{t.name}</span>
              {/if}
              <span class="acts">
                {#if t.kind === "custom"}
                  <button class="icon tiny ia-tilt" onclick={() => (renaming = t.id)} aria-label="Rename"><Pencil size={12} strokeWidth={1.8} /></button>
                {/if}
                <button class="icon tiny ia-pop" onclick={() => appearance.duplicate(t.id)} aria-label="Duplicate"><Copy size={12} strokeWidth={1.8} /></button>
                {#if t.kind === "custom"}
                  <button class="icon tiny ia-shake" onclick={() => appearance.remove(t.id)} aria-label="Delete"><Trash2 size={12} strokeWidth={1.8} /></button>
                {/if}
              </span>
            </div>
          </div>
        {/each}
      </div>

      {#if appearance.builtins.length}
        <h3 class="sp">Omarchy themes</h3>
        <div class="grid">
          {#each appearance.builtins as t, ci (t.id)}
            {@const on = t.id === appearance.activeId}
            {@const p = appearance.palette(t)}
            {@const wall = appearance.wallpapersFor(t)[0]}
            <div class="card" use:menu={themeMenu(t)} class:on class:still={ci > 7} style="--i: {ci + 2}">
              <button class="pv no-press" onclick={(e) => selectTheme(t.id, e)} style="--b: {p.background}; --s: {p.surface}; --f: {p.foreground}; --a: {p.accent}; --m: {p.magenta}" aria-label="Use {t.name}">
                {#if wall && thumbUrl(wall)}<img src={thumbUrl(wall)} alt="" loading="lazy" decoding="async" />{/if}
                <span class="mini"><i></i><i></i><i class="a"></i></span>
                {#if on}<span class="tick"><Check size={12} strokeWidth={2.5} /></span>{/if}
              </button>
              <div class="meta"><span class="tname">{t.name}</span></div>
            </div>
          {/each}
        </div>
      {/if}
    {:else if tab === "look"}
      <p class="note top">Editing <strong>{theme.name}</strong>{theme.kind !== "custom" ? ". Your first change saves a copy as a new theme." : "."}</p>

      <section>
        <h3>Corners</h3>
        <div class="seg two" role="radiogroup" aria-label="Corners" style="--i: {appearance.corners === 'square' ? 1 : 0}">
          <span class="seg-ink"></span>
          {#each [{ id: "rounded", label: "Rounded" }, { id: "square", label: "Square" }] as c (c.id)}
            <button role="radio" aria-checked={appearance.corners === c.id} class:on={appearance.corners === c.id} onclick={() => appearance.setCorners(c.id as "rounded" | "square")}>
              <span class="corner {c.id}" aria-hidden="true"></span>{c.label}
            </button>
          {/each}
        </div>
        <p class="note">Applies to the whole app and every theme.</p>
      </section>

      <section>
        <h3>Background</h3>
        <div class="seg" role="radiogroup" aria-label="Background" style="--i: {MODES.findIndex((m) => m.id === theme.background.mode)}">
          <span class="seg-ink"></span>
          {#each MODES as m (m.id)}
            <button role="radio" aria-checked={theme.background.mode === m.id} class:on={theme.background.mode === m.id} onclick={() => appearance.update((t) => (t.background.mode = m.id))}>{m.label}</button>
          {/each}
        </div>

        {#if theme.background.mode === "transparent"}
          <label class="range">
            <span>Window <output>{theme.background.opacity}%</output></span>
            <input type="range" min="20" max="100" value={theme.background.opacity} oninput={(e) => appearance.update((t) => (t.background.opacity = +e.currentTarget.value))} />
          </label>
          <p class="note">Your desktop shows through. Blur comes from the compositor (Hyprland's blur setting).</p>
        {:else if theme.background.mode === "image"}
          <div class="walls">
            <button class="wall add ia-pop" onclick={chooseImage} aria-label="Import an image"><ImagePlus size={18} strokeWidth={1.6} /><span>Import</span></button>
            {#if appearance.desktopWallpaper}
              <button class="wall" class:on={theme.background.image === appearance.desktopWallpaper || !theme.background.image} onclick={() => appearance.update((t) => (t.background.image = appearance.desktopWallpaper))} aria-label="Desktop wallpaper">
                {#if thumbUrl(appearance.desktopWallpaper, 240)}<img src={thumbUrl(appearance.desktopWallpaper, 240)} alt="" decoding="async" />{/if}<span>Desktop</span>
              </button>
            {/if}
            {#if theme.background.image && theme.background.image !== appearance.desktopWallpaper && !appearance.wallpapersFor(theme).includes(theme.background.image)}
              <button class="wall on" aria-label="Current image">{#if thumbUrl(theme.background.image, 240)}<img src={thumbUrl(theme.background.image, 240)} alt="" decoding="async" />{/if}</button>
            {/if}
            {#each appearance.wallpapersFor(theme).slice(0, 7) as w}
              <button class="wall" class:on={theme.background.image === w} onclick={() => appearance.update((t) => (t.background.image = w))} aria-label="Theme wallpaper">
                {#if thumbUrl(w, 240)}<img src={thumbUrl(w, 240)} alt="" loading="lazy" decoding="async" />{/if}
              </button>
            {/each}
          </div>
          <label class="range">
            <span>Blur <output>{theme.background.blur}px</output></span>
            <input type="range" min="0" max="60" value={theme.background.blur} oninput={(e) => appearance.update((t) => (t.background.blur = +e.currentTarget.value))} />
          </label>
          <label class="range">
            <span>Dim <output>{theme.background.dim}%</output></span>
            <input type="range" min="0" max="90" value={theme.background.dim} oninput={(e) => appearance.update((t) => (t.background.dim = +e.currentTarget.value))} />
          </label>
        {/if}
        {#if theme.background.mode !== "solid"}
          <label class="range">
            <span>Panels <output>{theme.background.panel}%</output></span>
            <input type="range" min="20" max="100" value={theme.background.panel} oninput={(e) => appearance.update((t) => (t.background.panel = +e.currentTarget.value))} />
          </label>
        {/if}
      </section>

      <section>
        <h3>Colours</h3>
        <ul class="swatches">
          {#each TOKENS as t, ti (t.key)}
            {@const value = appearance.color(t.key)}
            <li style="--d: {ti}">
              <label class="sw" style="--c: {value}">
                <input type="color" {value} onchange={(e) => setColor(t.key, e.currentTarget.value)} aria-label="{t.label} colour" />
              </label>
              <span class="lab">{t.label}</span>
              <input class="hex" {value} spellcheck="false" onchange={(e) => setColor(t.key, e.currentTarget.value)} aria-label="{t.label} hex" />
            </li>
          {/each}
        </ul>
      </section>

      <section>
        <h3>Text</h3>
        {#each [{ which: "ui", label: "Interface font", ph: "System default" }, { which: "code", label: "Code font", ph: "Theme monospace" }] as f}
          {@const w = f.which as "ui" | "code"}
          <div class="font">
            <span class="lab">{f.label}</span>
            <div class="font-row">
              <input class="field" placeholder={f.ph} value={w === "ui" ? theme.font.ui : theme.font.code} onchange={(e) => setFamily(w, e.currentTarget.value.trim())} aria-label={f.label} />
              <button class="icon import ia-pop" onclick={() => chooseFont(w)} title="Import a font file" aria-label="Import a font file"><Type size={15} strokeWidth={1.6} /></button>
            </div>
          </div>
        {/each}
        <p class="note">Type an installed font's name, or import a .ttf, .otf or .woff2 file.</p>
        <label class="range">
          <span>Chat text <output>{theme.font.size}px</output></span>
          <input type="range" min="12" max="18" value={theme.font.size} oninput={(e) => appearance.update((t) => (t.font.size = +e.currentTarget.value))} />
        </label>
      </section>
    {:else}
      <section class="first">
        <div class="row-head">
          <h3>Claude account</h3>
          <button class="icon small ia-spin" onclick={() => account.refresh()} aria-label="Refresh" class:spinning={account.checking}><RefreshCw size={13} strokeWidth={1.7} /></button>
        </div>
        {#if !st}
          <p class="note">Checking…</p>
        {:else if !st.installed}
          <p class="note">Claude Code wasn't found. Install it with <code>curl -fsSL https://claude.ai/install.sh | bash</code>, or set its path below.</p>
        {:else if st.loggedIn}
          <div class="acct">
            <span class="avatar">{(st.email ?? "?").slice(0, 1).toUpperCase()}</span>
            <span class="who"><span class="email">{st.email ?? "Signed in"}</span><span class="plan">Claude {st.plan ?? st.authMethod ?? ""}</span></span>
            <button class="ghost small" onclick={() => account.logout()} disabled={!inTauri}><LogOut size={13} strokeWidth={1.7} /> Sign out</button>
          </div>
          {#if account.usage}
            {#each [{ l: "5-hour limit", v: account.usage.fiveHour, r: account.usage.fiveHourResets }, { l: "Weekly limit", v: account.usage.sevenDay, r: account.usage.sevenDayResets }] as u}
              {#if u.v != null}
                <div class="usage">
                  <div class="urow"><span>{u.l}</span><output>{Math.round(u.v * 100)}% · {resets(u.r)}</output></div>
                  <div class="bar"><span style="width: {Math.min(100, u.v * 100)}%" class:high={u.v > 0.8}></span></div>
                </div>
              {/if}
            {/each}
          {:else}
            <p class="note">Reading your usage limits…</p>
          {/if}
        {:else}
          <p class="note">Not signed in. Sign-in opens in a terminal and your browser.</p>
          <button class="primary" onclick={() => account.login()} disabled={account.waitingForLogin}>
            <LogIn size={14} strokeWidth={1.8} />{account.waitingForLogin ? "Waiting for sign-in…" : "Sign in with Claude"}
          </button>
        {/if}
        <div class="font cli">
          <span class="lab">Claude Code path</span>
          <input class="field" placeholder={st?.path ?? "Found automatically"} value={account.customPath} spellcheck="false" onchange={(e) => account.setCustomPath(e.currentTarget.value.trim())} aria-label="Claude Code path" />
          {#if st?.version}<p class="note">{st.version}</p>{/if}
        </div>
      </section>
      <section>
        <div class="row-head">
          <h3>Notifications</h3>
          <button class="switch" class:on={notify.enabled} role="switch" aria-checked={notify.enabled} aria-label="Notifications" onclick={() => notify.set(!notify.enabled)}><i></i></button>
        </div>
        <p class="note">When Claude finishes a long reply or needs your answer while you're in another window or chat.</p>
        {#if notify.enabled}<button class="ghost small" onclick={() => notify.send("Nunchaku", "Notifications are on.", { force: true })} disabled={!inTauri}>Send a test</button>{/if}
      </section>
      <section>
        <h3>Nunchaku</h3>
        <p class="note">
          Version {updater.current ?? "preview"} ·
          {#if updater.phase === "checking"}checking for updates…
          {:else if updater.phase === "current"}up to date
          {:else if updater.phase === "available"}{updater.version} is available
          {:else if updater.phase === "downloading"}downloading {Math.round(updater.progress * 100)}%
          {:else if updater.phase === "ready"}update installed, restart to use it
          {:else if updater.phase === "error"}couldn't check: {updater.error}
          {:else}updates come from GitHub{/if}
        </p>
        {#if updater.phase === "available"}
          <button class="primary" onclick={() => updater.install()}>Install {updater.version}</button>
        {:else if updater.phase === "ready"}
          <button class="primary" onclick={() => updater.restart()}>Restart now</button>
        {:else}
          <button class="ghost small" onclick={() => updater.check()} disabled={!inTauri || updater.phase === "checking" || updater.phase === "downloading"}>Check for updates</button>
        {/if}
      </section>
    {/if}
    </div>
    {/key}
  </div>

  {#if tab === "look" && theme.kind === "custom"}
    <footer>
      <button class="ghost ia-spin" onclick={() => appearance.select("live")}><RotateCcw size={14} strokeWidth={1.7} /> Back to Omarchy theme</button>
    </footer>
  {/if}
</aside>

<style>
  .scrim {
    position: absolute;
    inset: 0;
    z-index: 30;
    background: color-mix(in oklab, var(--background) 40%, transparent);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.2s ease-out;
  }
  .scrim.open {
    opacity: 1;
    pointer-events: auto;
  }

  /* Only transform and opacity animate: no layout, no shadow repaint. */
  .sheet {
    position: absolute;
    top: 8px;
    right: 8px;
    bottom: 8px;
    z-index: 31;
    width: min(380px, calc(100% - 16px));
    display: flex;
    flex-direction: column;
    border-radius: var(--r-md);
    background: var(--surface);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 18px 40px -16px rgb(0 0 0 / 0.6);
    transform: translate3d(24px, 0, 0);
    opacity: 0;
    visibility: hidden;
    transition:
      transform 0.26s var(--ease-out),
      opacity 0.18s ease-out,
      visibility 0s linear 0.26s;
  }
  @media (prefers-reduced-motion: reduce) {
    .sheet {
      transform: none;
    }
  }
  .sheet.open {
    transform: none;
    opacity: 1;
    visibility: visible;
    transition:
      transform 0.32s var(--ease-spring),
      opacity 0.16s ease-out,
      visibility 0s;
  }

  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 12px 10px 8px 14px;
  }
  .tabs {
    position: relative;
    flex: 1;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    padding: 3px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 55%, transparent);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .tabs button {
    position: relative;
    z-index: 1;
    height: 28px;
    border-radius: 6px;
    color: var(--text-2);
    font-size: 12.5px;
    transition: color 0.2s;
  }
  .tabs button.on,
  .tabs button:hover {
    color: var(--foreground);
  }
  .ink,
  .seg-ink {
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 3px;
    width: calc((100% - 6px) / 3);
    border-radius: 6px;
    background: var(--press);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    transform: translateX(calc(100% * var(--i)));
    transition: transform 0.35s var(--ease-spring);
  }

  .content {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 6px 16px 20px;
  }
  /* Sections stagger in each time the sheet or a tab opens. */
  .sheet.open .pane > :global(*) {
    animation: deal 0.45s var(--ease-out) backwards;
  }
  .sheet.open .pane > :global(:nth-child(2)) {
    animation-delay: 0.05s;
  }
  .sheet.open .pane > :global(:nth-child(3)) {
    animation-delay: 0.1s;
  }
  .sheet.open .pane > :global(:nth-child(4)) {
    animation-delay: 0.15s;
  }
  .sheet.open .pane > :global(:nth-child(n + 5)) {
    animation-delay: 0.2s;
  }
  .toast {
    padding: 8px 10px;
    border-radius: var(--r-sm);
    background: var(--accent-soft);
    color: var(--foreground);
  }
  section {
    padding: 16px 0 18px;
  }
  section + section {
    border-top: 1px solid var(--line);
  }
  section.first {
    padding-top: 8px;
  }
  h3 {
    margin: 0 0 12px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text-2);
  }
  h3.sp {
    margin-top: 22px;
  }
  .row-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 8px 0 10px;
  }
  .row-head h3 {
    margin: 0;
  }
  .note {
    margin: 10px 0 0;
    color: var(--faint);
    font-size: 12px;
    line-height: 1.5;
  }
  .note.top {
    margin: 6px 0 4px;
  }
  .note strong {
    color: var(--foreground);
    font-weight: 500;
  }
  .note code {
    font-size: 11px;
    color: var(--text-2);
    user-select: all;
  }

  .icon {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-sm);
    color: var(--faint);
    transition: background 0.15s, color 0.15s, transform 0.15s var(--ease-spring);
  }
  .icon.small {
    width: 24px;
    height: 24px;
  }
  .icon.tiny {
    width: 24px;
    height: 24px;
    border-radius: 6px;
  }
  .icon:hover {
    background: var(--hover);
    color: var(--foreground);
  }
  .icon:active {
    transform: scale(0.88);
  }

  /* Theme gallery */
  .grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }
  .card {
    min-width: 0;
  }
  .pv {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 10;
    border-radius: var(--r-sm);
    overflow: hidden;
    background: var(--b);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--f) 14%, transparent);
    transition: transform 0.25s var(--ease-spring), box-shadow 0.2s;
  }
  .card:hover .pv {
    transform: translateY(-3px);
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--f) 22%, transparent),
      0 10px 20px -12px rgb(0 0 0 / 0.6);
  }
  .card .pv:active {
    transform: scale(0.96);
    transition-duration: 60ms;
  }
  .card:hover .pv img {
    transform: scale(1.06);
  }
  .card:hover .mini {
    transform: translateY(-2px);
  }
  .mini,
  .pv img {
    transition: transform 0.5s var(--ease-out);
  }
  /* Cards deal in when the gallery opens. */
  .card {
    animation: deal 0.42s var(--ease-out) backwards;
    animation-delay: calc(var(--i, 0) * 28ms);
  }
  .card.still {
    animation: none;
  }
  @keyframes deal {
    from {
      opacity: 0;
      transform: translateY(10px) scale(0.97);
    }
  }
  .card.on .pv {
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--a) 70%, transparent),
      0 0 0 3px color-mix(in oklab, var(--a) 25%, transparent);
  }
  .pv img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.85;
  }
  .mini {
    position: absolute;
    inset: 12% 10% 12% 34%;
    border-radius: 6px;
    background: color-mix(in oklab, var(--s) 88%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--f) 12%, transparent);
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 3px;
    padding: 6px;
  }
  .mini i {
    height: 3px;
    width: 70%;
    border-radius: 2px;
    background: color-mix(in oklab, var(--f) 55%, transparent);
  }
  .mini i:nth-child(2) {
    width: 45%;
  }
  .mini i.a {
    align-self: flex-end;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--a);
    box-shadow: -14px 0 0 -2px var(--m);
  }
  .tick {
    position: absolute;
    top: 6px;
    left: 6px;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    background: var(--a);
    color: var(--b);
    animation: pop 0.35s var(--ease-spring);
  }
  @keyframes pop {
    from {
      transform: scale(0);
    }
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 26px;
    padding: 4px 2px 0;
  }
  .tname {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: var(--text-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .card.on .tname {
    color: var(--foreground);
  }
  .acts {
    display: flex;
    opacity: 0;
    transition: opacity 0.15s;
  }
  .card:hover .acts,
  .acts:focus-within {
    opacity: 1;
  }
  .rename {
    flex: 1;
    min-width: 0;
    height: 22px;
    padding: 0 6px;
    border: 0;
    border-radius: 6px;
    background: var(--hover);
    font-size: 12px;
    outline: none;
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 50%, transparent);
  }

  /* Wallpapers */
  .walls {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin-top: 14px;
  }
  .wall {
    position: relative;
    aspect-ratio: 16 / 10;
    border-radius: 8px;
    overflow: hidden;
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
    color: var(--text-2);
    font-size: 11px;
    display: grid;
    place-items: center;
    transition: transform 0.25s var(--ease-spring), box-shadow 0.2s;
  }
  .wall:hover img {
    transform: scale(1.08);
  }
  .wall img {
    transition: transform 0.45s var(--ease-out);
  }
  .wall.on {
    animation: picked 0.4s var(--ease-spring);
  }
  @keyframes picked {
    40% {
      transform: scale(0.94);
    }
  }
  .wall.on {
    box-shadow: 0 0 0 2px var(--accent);
  }
  .wall img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .wall span {
    position: relative;
    padding: 1px 6px;
    border-radius: 999px;
    background: rgb(0 0 0 / 0.45);
    color: #fff;
  }
  .wall.add {
    gap: 2px;
    align-content: center;
  }
  .wall.add span {
    background: none;
    color: var(--text-2);
  }

  /* Segmented */
  .seg {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    padding: 3px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 55%, transparent);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .seg button {
    position: relative;
    z-index: 1;
    height: 28px;
    border-radius: 6px;
    color: var(--text-2);
    font-size: 12.5px;
    transition: color 0.2s;
  }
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
  .seg.two {
    grid-template-columns: repeat(2, 1fr);
  }
  .seg.two .seg-ink {
    width: calc((100% - 6px) / 2);
  }
  .seg button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  /* A corner drawn as the shape it picks. Kept rounded in square mode so the
     choice still shows what "Rounded" means. */
  .corner {
    width: 12px;
    height: 12px;
    border-top: 1.6px solid currentColor;
    border-left: 1.6px solid currentColor;
  }
  .corner.rounded {
    border-top-left-radius: 7px !important;
  }
  .seg button.on,
  .seg button:hover {
    color: var(--foreground);
  }

  .range {
    display: grid;
    gap: 8px;
    margin-top: 16px;
  }
  .range > span {
    display: flex;
    justify-content: space-between;
  }
  output {
    color: var(--faint);
    font-variant-numeric: tabular-nums;
  }
  input[type="range"] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 4px;
    border-radius: 999px;
    background: var(--press);
    outline: none;
  }
  input[type="range"]::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--accent) 20%, transparent);
    cursor: pointer;
    transition: transform 0.15s var(--ease-spring);
  }
  input[type="range"]:active::-webkit-slider-thumb {
    transform: scale(1.25);
  }

  .swatches {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
  }
  .swatches li {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 34px;
  }
  .sw {
    position: relative;
    width: 22px;
    height: 22px;
    border-radius: 6px;
    flex: none;
    background: var(--c);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--foreground) 18%, transparent);
    cursor: pointer;
    transition: transform 0.2s var(--ease-spring);
  }
  .sw:hover {
    transform: scale(1.15) rotate(-6deg);
  }
  .swatches li {
    animation: deal 0.36s var(--ease-out) backwards;
  }
  .swatches li {
    animation-delay: calc(var(--d, 0) * 18ms + 80ms);
  }
  .sw input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .lab {
    flex: 1;
  }
  .hex {
    width: 80px;
    height: 26px;
    padding: 0 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-family: var(--font-code);
    font-size: 11.5px;
    color: var(--text-2);
  }
  .hex:hover,
  .hex:focus {
    background: var(--hover);
    outline: none;
    color: var(--foreground);
  }

  .font + .font {
    margin-top: 12px;
  }
  .font .lab {
    display: block;
    margin-bottom: 6px;
  }
  .font-row {
    display: flex;
    gap: 6px;
  }
  .field {
    flex: 1;
    width: 100%;
    height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 50%, transparent);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .field::placeholder {
    color: var(--faint);
  }
  .field:focus {
    outline: none;
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 50%, transparent);
  }
  .import {
    width: 34px;
    height: 34px;
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .cli {
    margin-top: 18px;
  }

  .acct {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .avatar {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    flex: none;
    font-weight: 600;
    color: var(--accent);
    background: var(--accent-soft);
  }
  .who {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.35;
  }
  .email {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .plan {
    font-size: 12px;
    color: var(--faint);
    text-transform: capitalize;
  }
  .usage {
    margin-top: 14px;
  }
  .urow {
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
  }
  .bar {
    height: 4px;
    border-radius: 999px;
    background: var(--press);
    overflow: hidden;
  }
  .bar span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
    transform-origin: left;
    animation: fill 0.9s var(--ease-out) 0.15s backwards;
    transition: width 0.5s var(--ease-out);
  }
  @keyframes fill {
    from {
      transform: scaleX(0);
    }
  }
  .bar span.high {
    background: var(--yellow);
  }

  .primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    margin-top: 12px;
    padding: 0 14px;
    border-radius: 999px;
    color: var(--background);
    background: var(--accent);
    font-weight: 500;
    transition: transform 0.15s var(--ease-spring);
  }
  .primary:active {
    transform: scale(0.95);
  }
  .primary:disabled {
    color: var(--text-2);
    background: var(--hover);
  }
  .ghost {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 32px;
    padding: 0 12px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    transition: background 0.15s, color 0.15s, transform 0.15s var(--ease-spring);
  }
  .ghost.small {
    height: 28px;
    padding: 0 10px;
    font-size: 12px;
  }
  .ghost:hover {
    background: var(--hover);
    color: var(--foreground);
  }
  .ghost:active {
    transform: scale(0.95);
  }
  .spinning :global(svg) {
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  footer {
    padding: 10px 16px 14px;
    border-top: 1px solid var(--line);
  }
</style>
