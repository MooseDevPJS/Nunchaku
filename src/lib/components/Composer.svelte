<script lang="ts">
  import { ArrowUp, Paperclip, Square, FoldVertical } from "@lucide/svelte";
  import UsageRing from "./UsageRing.svelte";
  import { rise } from "../motion";
  import { store, MODES, type ModeId } from "../chats.svelte";
  import { account, pickFiles, inTauri } from "../claude.svelte";
  import type { Attachment } from "../chats.svelte";
  import { prepImage, imageFromPath, clipboardImage, projectFiles, rankFiles, IMAGE_EXT } from "../attach";
  import { X as XIcon, GitBranch, TerminalSquare } from "@lucide/svelte";
  import Picker from "./Picker.svelte";
  import Effort, { EFFORTS } from "./Effort.svelte";
  import { onMount } from "svelte";
  import { launch, flipFrom, kick, pop, shrink, EASE_OUT } from "../motion";
  import { menu } from "../contextmenu.svelte";
  import { Paperclip as AttachIcon, Eraser } from "@lucide/svelte";
  const composerMenu = () => [
    { label: "Attach files or images…", icon: AttachIcon, disabled: !inTauri || !store.project, action: attach },
    { label: "Clear", icon: Eraser, disabled: !text, action: () => ((text = ""), queueMicrotask(grow)) },
  ];

  let text = $state("");
  let area: HTMLTextAreaElement;
  const ready = $derived(account.connected && !!store.project);
  /** Images going with the next message. */
  let images = $state<Attachment[]>([]);
  /** `!command` runs in the project instead of going to Claude. */
  const shellMode = $derived(text.startsWith("!"));
  // While Claude works, a message is queued and read as soon as it can be.
  const canSend = $derived((text.trim().length > 0 && (!shellMode || text.slice(1).trim().length > 0)) || (images.length > 0 && !shellMode));
  const sendReady = $derived(canSend && ready);
  const cwd = $derived(store.active ? store.cwdOf(store.active) : (store.project?.path ?? null));

  // ---------- `/` commands and `@` files, anywhere in the text ----------
  const cmds = $derived(account.commands[cwd ?? "~"] ?? account.commands[store.project?.path ?? "~"] ?? account.commands["~"] ?? []);
  $effect(() => {
    if (account.connected) account.probe(store.project?.path ?? null);
  });
  let caret = $state(0);
  let hidden = $state(false);
  let sel = $state(0);
  let list: HTMLDivElement | undefined = $state();
  let files = $state<string[]>([]);

  /** The `/word` or `@path` being typed at the caret, if any. */
  const token = $derived.by(() => {
    const before = text.slice(0, caret);
    const m = before.match(/(^|\s)([/@])([^\s]*)$/);
    if (!m || shellMode) return null;
    return { kind: m[2] === "/" ? ("slash" as const) : ("file" as const), start: caret - m[3].length - 1, q: m[3] };
  });
  $effect(() => {
    if (token?.kind === "file" && cwd) projectFiles(cwd).then((f) => (files = f));
  });
  const matches = $derived.by((): { key: string; label: string; desc?: string; insert: string }[] => {
    if (!token) return [];
    if (token.kind === "file")
      return rankFiles(files, token.q).map((f) => {
        const i = f.lastIndexOf("/");
        return { key: f, label: f.slice(i + 1), desc: i > 0 ? f.slice(0, i) : "", insert: `@${f}` };
      });
    const q = token.q.toLowerCase();
    const score = (c: (typeof cmds)[number]) =>
      c.name.toLowerCase().startsWith(q) ? 0 : c.name.toLowerCase().includes(q) ? 1 : c.description.toLowerCase().includes(q) ? 2 : 9;
    return cmds
      .map((c) => ({ c, s: score(c) }))
      .filter((x) => x.s < 9)
      .sort((a, b) => a.s - b.s || a.c.name.localeCompare(b.c.name))
      .map(({ c }) => ({ key: c.name, label: `/${c.name}`, desc: c.description, insert: `/${c.name}` }));
  });
  const paletteOpen = $derived(matches.length > 0 && !hidden);
  $effect(() => {
    token?.q;
    token?.kind;
    sel = 0;
    hidden = false;
  });
  $effect(() => {
    list?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  });
  /** The command typed so far, to show what it takes after it. */
  const typed = $derived.by(() => {
    const m = text.match(/(?:^|\s)\/(\S+)\s/);
    return m ? cmds.find((c) => c.name === m[1]) : undefined;
  });
  const hint = $derived(
    shellMode
      ? `Runs in ${cwd?.split(/[\\/]/).pop() ?? "the project"}. Claude sees the output with your next message.`
      : typed?.name === "compact"
        ? "Optional: say what the summary must keep, then press Enter."
        : typed?.argumentHint && /\/\S+\s*$/.test(text)
          ? typed.argumentHint
          : null,
  );

  function setCaret(at: number) {
    caret = at;
    queueMicrotask(() => {
      grow();
      area.focus();
      area.setSelectionRange(at, at);
    });
  }
  function trackCaret() {
    caret = area?.selectionStart ?? text.length;
  }

  function choose(m: { insert: string }) {
    if (!token) return;
    const after = text.slice(caret).replace(/^\S*/, "");
    const head = text.slice(0, token.start) + m.insert + " ";
    text = head + after.replace(/^\s+/, "");
    setCaret(head.length);
  }

  function compact() {
    text = "/compact " + text.replace(/^\/compact\s*/, "");
    setCaret(text.length);
  }

  // ---------- Images and files: paste, drop, attach ----------
  let dropping = $state(false);
  let attachErr = $state<string | null>(null);

  async function addImage(p: Promise<Attachment | null>) {
    try {
      const a = await p;
      if (a) images = [...images, a];
    } catch (err) {
      attachErr = String(err).replace(/^Error: /, "");
      setTimeout(() => (attachErr = null), 4000);
    }
  }
  function rel(f: string) {
    const root = cwd?.replace(/[\\/]+$/, "");
    return root && f.startsWith(root + "/") ? f.slice(root.length + 1) : f;
  }
  function insertRefs(paths: string[]) {
    if (!paths.length) return;
    const refs = paths.map((f) => "@" + rel(f)).join(" ");
    text = (text.trimEnd() + (text.trim() ? " " : "") + refs + " ").trimStart();
    setCaret(text.length);
  }
  /** Images attach, anything else becomes an @ mention. */
  function addPaths(paths: string[]) {
    for (const p of paths.filter((f) => IMAGE_EXT.test(f))) addImage(imageFromPath(p));
    insertRefs(paths.filter((f) => !IMAGE_EXT.test(f)));
  }

  async function paste(e: ClipboardEvent) {
    const dt = e.clipboardData;
    const blobs = [...(dt?.items ?? [])].filter((i) => i.kind === "file" && i.type.startsWith("image/")).map((i) => i.getAsFile()).filter((f): f is File => !!f);
    if (blobs.length) {
      e.preventDefault();
      for (const b of blobs) addImage(prepImage(b, b.name || "Pasted image"));
      return;
    }
    // WebKitGTK often leaves a copied image out of the paste event: ask the
    // system clipboard directly when there's no text to paste.
    if (inTauri && !dt?.getData("text/plain")) {
      e.preventDefault();
      addImage(clipboardImage());
    }
  }

  // Browser preview only; in the app, Tauri hands over dropped paths.
  function htmlDrop(e: DragEvent) {
    if (inTauri) return;
    e.preventDefault();
    dropping = false;
    for (const f of [...(e.dataTransfer?.files ?? [])]) if (f.type.startsWith("image/")) addImage(prepImage(f, f.name));
  }

  onMount(() => {
    if (!inTauri) return;
    let off: (() => void) | undefined;
    import("@tauri-apps/api/webview").then(async ({ getCurrentWebview }) => {
      off = await getCurrentWebview().onDragDropEvent((ev) => {
        const t = ev.payload.type;
        if (t === "enter" || t === "over") dropping = true;
        else if (t === "leave") dropping = false;
        else if (t === "drop") {
          dropping = false;
          if (store.project) addPaths(ev.payload.paths);
        }
      });
    });
    return () => off?.();
  });
  const mode = $derived(MODES.find((m) => m.id === store.mode)!);

  export function focus() {
    area?.focus();
  }

  let form: HTMLFormElement;
  let sendBtn: HTMLButtonElement | undefined = $state();
  let effortOpen = $state(false);
  let effortRoot: HTMLDivElement;
  const effort = $derived(EFFORTS.find((e) => e.id === store.effort)!);
  const effortIndex = $derived(EFFORTS.findIndex((e) => e.id === store.effort));

  function send() {
    if (!sendReady) return;
    if (shellMode) {
      store.runShell(text.slice(1).trim());
      text = "";
      setCaret(0);
      return;
    }
    // Remember where the text left from, so the bubble flies up out of here
    // and a composer that moves (centre → dock) glides to its new place.
    launch.rect = area.getBoundingClientRect();
    launch.composer = form.getBoundingClientRect();
    kick(sendBtn?.querySelector("svg"), [
      { transform: "translateY(0)", opacity: 1 },
      { transform: "translateY(-18px)", opacity: 0, offset: 0.45 },
      { transform: "translateY(14px)", opacity: 0, offset: 0.46 },
      { transform: "translateY(0)", opacity: 1 },
    ], { duration: 520, easing: EASE_OUT });
    store.send(text.trim(), images);
    text = "";
    images = [];
    setCaret(0);
  }

  $effect(() => {
    if (store.prefill != null) {
      text = store.prefill;
      store.prefill = null;
      queueMicrotask(() => (grow(), area?.focus()));
    }
  });

  onMount(() => {
    if (launch.composer) {
      flipFrom(form, launch.composer, { duration: 520 });
      launch.composer = null;
      area?.focus();
    }
  });

  function outside(e: PointerEvent) {
    if (effortOpen && !effortRoot.contains(e.target as Node)) effortOpen = false;
  }

  function grow() {
    if (!area) return;
    area.style.height = "auto";
    area.style.height = Math.min(area.scrollHeight, 240) + "px";
  }

  function key(e: KeyboardEvent) {
    if (paletteOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
        return;
      }
      if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") {
        e.preventDefault();
        choose(matches[sel]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        hidden = true;
        return;
      }
    }
    if (e.key === "Backspace" && !text && images.length) {
      images = images.slice(0, -1);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  }

  async function attach() {
    addPaths(await pickFiles(cwd ?? undefined));
  }

  const placeholder = $derived(
    !store.project
      ? "Add a project folder first"
      : store.busy
        ? "Add a message, Claude reads it next…"
        : store.active
          ? "Reply to Claude · / commands · @ files · ! shell"
          : `Ask Claude about ${store.project.name} · / commands · @ files`,
  );
</script>

<svelte:window onpointerdown={outside} onkeydown={(e) => e.key === "Escape" && effortOpen && ((effortOpen = false), e.stopPropagation())} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<form
  bind:this={form}
  use:menu={composerMenu}
  class="composer"
  class:ready={sendReady}
  class:shell={shellMode}
  class:dropping
  onsubmit={(e) => (e.preventDefault(), send())}
  ondragover={(e) => !inTauri && (e.preventDefault(), (dropping = true))}
  ondragleave={() => !inTauri && (dropping = false)}
  ondrop={htmlDrop}
  onclick={(e) => !(e.target as HTMLElement).closest("button") && area.focus()}
>
  {#if paletteOpen && token}
    <div class="slash-pop" id="nk-palette" role="listbox" aria-label={token.kind === "slash" ? "Commands" : "Files"} bind:this={list} in:pop={{ y: 8, from: 0.96 }} out:shrink>
      {#each matches as c, i (c.key)}
        <button
          type="button"
          class="cmd"
          class:file={token.kind === "file"}
          class:sel={i === sel}
          role="option"
          id="nk-opt-{i}"
          tabindex="-1"
          aria-selected={i === sel}
          data-i={i}
          onpointerenter={() => (sel = i)}
          onclick={() => choose(c)}
          style="--i: {Math.min(i, 8)}"
        >
          <span class="cname">{c.label}</span>
          {#if c.desc}<span class="cdesc">{c.desc}</span>{/if}
        </button>
      {/each}
    </div>
  {/if}

  {#if dropping}
    <div class="drop" in:pop={{ y: 0, from: 0.98 }} out:shrink>Drop to attach · images go to Claude, other files become @ mentions</div>
  {/if}

  {#if images.length || attachErr}
    <div class="atts">
      {#each images as im, i (im.thumb)}
        <span class="att" in:pop={{ y: 4, from: 0.8 }} out:shrink>
          <img src={im.thumb} alt={im.name ?? "Image"} />
          <button type="button" class="att-x" onclick={() => (images = images.filter((_, k) => k !== i))} aria-label="Remove image" title="Remove"><XIcon size={11} strokeWidth={2.4} /></button>
        </span>
      {/each}
      {#if attachErr}<span class="att-err" in:rise={{ y: 3 }}>{attachErr}</span>{/if}
    </div>
  {/if}

  <textarea
    bind:this={area}
    bind:value={text}
    oninput={() => (grow(), trackCaret())}
    onkeydown={key}
    onkeyup={trackCaret}
    onclick={trackCaret}
    onselect={trackCaret}
    onpaste={paste}
    rows="2"
    {placeholder}
    disabled={!store.project}
    aria-label="Message"
    aria-autocomplete="list"
    aria-controls={paletteOpen ? "nk-palette" : undefined}
    aria-activedescendant={paletteOpen ? `nk-opt-${sel}` : undefined}
  ></textarea>
  {#if hint}<div class="hint" in:rise={{ y: 3, duration: 240 }}>{hint}</div>{/if}

  <div class="row">
    {#if shellMode}
      <span class="mode-chip" in:pop={{ y: 0, from: 0.8 }}><TerminalSquare size={13} strokeWidth={1.8} /> Shell</span>
    {/if}
    {#if !store.active && store.draftWorktree}
      <span class="mode-chip wt" in:pop={{ y: 0, from: 0.8 }} title="This chat gets its own git worktree and branch">
        <GitBranch size={13} strokeWidth={1.8} /> New worktree
        <button type="button" class="chip-x" onclick={() => (store.draftWorktree = false)} aria-label="Don't use a worktree"><XIcon size={11} strokeWidth={2.2} /></button>
      </span>
    {/if}
    <button type="button" class="tool ia-wiggle" onclick={attach} disabled={!inTauri || !store.project} aria-label="Attach files or images" title="Attach files or images (or paste / drop them)">
      <Paperclip size={16} strokeWidth={1.6} />
    </button>
    {#if store.active?.messages.length}
      <button type="button" class="tool ia-wiggle" onclick={compact} disabled={store.busy} aria-label="Compact conversation" title="Compact: summarize the conversation so far to free up context. Add what to keep after /compact.">
        <FoldVertical size={16} strokeWidth={1.6} />
      </button>
    {/if}
    <div class="eff-wrap" bind:this={effortRoot}>
      <button type="button" class="eff-chip" class:galaxy={effortIndex === EFFORTS.length - 1} class:open={effortOpen} onclick={() => (effortOpen = !effortOpen)} aria-haspopup="dialog" aria-expanded={effortOpen} title="Effort">
        <span class="bars" aria-hidden="true">{#each EFFORTS as _, i}<i class:on={i <= effortIndex} style="--i: {i}"></i>{/each}</span>
        {#key effort.id}<span class="eff-name">{effort.name}</span>{/key}
      </button>
      {#if effortOpen}
        <div class="eff-pop" in:pop={{ y: 8, from: 0.92 }} out:shrink>
          <Effort bind:value={store.effort} defaultId={store.project?.effort ?? store.defaultEffort} />
        </div>
      {/if}
    </div>
    <Picker items={MODES} value={store.mode} label={mode.name} title="Permissions" up ghost onpick={(id) => store.setMode(id as ModeId)} />
    <span class="spacer"></span>
    {#if account.connected}<UsageRing onCompact={compact} />{/if}
    {#if store.busy}
      <button type="button" class="send busy" onclick={() => store.stop()} aria-label="Stop" title="Stop (keeps the chat)" in:pop={{ from: 0.5, y: 0 }}>
        <Square size={11} strokeWidth={0} fill="currentColor" />
      </button>
    {/if}
    {#if !store.busy || canSend}
      <button type="submit" class="send ia-lift" bind:this={sendBtn} disabled={!sendReady} aria-label={store.busy ? "Queue message" : "Send"} title={store.busy ? "Queue: Claude reads it next (Enter)" : "Send (Enter)"} in:pop={{ from: 0.6, y: 0 }}>
        <ArrowUp size={16} strokeWidth={2.2} />
      </button>
    {/if}
  </div>
</form>

<style>
  .composer {
    position: relative;
    cursor: text;
    max-width: 760px;
    margin: 0 auto;
    padding: 14px 12px 10px 16px;
    border-radius: var(--r-lg);
    background: color-mix(in oklab, var(--surface) 72%, transparent);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      inset 0 1px 0 color-mix(in oklab, var(--foreground) 6%, transparent),
      0 10px 30px -18px rgb(0 0 0 / 0.7);
    transition: box-shadow 0.25s var(--ease-out);
  }
  .composer:focus-within {
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--accent) 45%, transparent),
      inset 0 1px 0 color-mix(in oklab, var(--accent) 20%, transparent),
      0 0 0 4px color-mix(in oklab, var(--accent) 7%, transparent),
      0 10px 30px -18px rgb(0 0 0 / 0.7);
  }

  textarea {
    transition: height 0.16s var(--ease-out);
    display: block;
    width: 100%;
    min-height: 44px;
    resize: none;
    border: 0;
    outline: 0;
    background: transparent;
    font-size: var(--text-size);
    line-height: 1.55;
    caret-color: var(--accent);
  }
  textarea::placeholder {
    color: var(--faint);
  }
  textarea:focus-visible {
    outline: none;
  }
  textarea:disabled {
    cursor: default;
  }

  .composer.shell {
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--green) 45%, transparent),
      0 0 0 4px color-mix(in oklab, var(--green) 7%, transparent),
      0 10px 30px -18px rgb(0 0 0 / 0.7);
  }
  .composer.shell textarea {
    font-family: var(--font-code);
    font-size: 13px;
  }
  .composer.dropping {
    box-shadow:
      inset 0 0 0 1.5px color-mix(in oklab, var(--accent) 70%, transparent),
      0 0 0 6px color-mix(in oklab, var(--accent) 10%, transparent);
  }
  .drop {
    position: absolute;
    inset: 6px;
    z-index: 5;
    display: grid;
    place-items: center;
    border-radius: calc(var(--r-lg) - 4px);
    background: color-mix(in oklab, var(--surface) 92%, var(--accent) 8%);
    color: var(--foreground);
    font-size: 13px;
    pointer-events: none;
  }
  .atts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 10px;
  }
  .att {
    position: relative;
    display: block;
    width: 64px;
    height: 64px;
    border-radius: var(--r-md);
    box-shadow: inset 0 0 0 1px var(--line-strong);
  }
  .att img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: var(--r-md);
  }
  .att-x {
    position: absolute;
    top: -8px;
    right: -8px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    color: var(--foreground);
    background: var(--raised);
    box-shadow: inset 0 0 0 1px var(--line-strong), 0 2px 6px rgb(0 0 0 / 0.4);
    opacity: 0;
    transition: opacity 0.15s;
  }
  .att:hover .att-x,
  .att-x:focus-visible {
    opacity: 1;
  }
  .att-err {
    font-size: 12px;
    color: color-mix(in oklab, var(--red) 60%, var(--foreground));
  }
  .mode-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 9px;
    margin-right: 2px;
    border-radius: 999px;
    font-size: 12px;
    color: color-mix(in oklab, var(--green) 70%, var(--foreground));
    background: color-mix(in oklab, var(--green) 12%, transparent);
  }
  .mode-chip.wt {
    color: color-mix(in oklab, var(--accent) 75%, var(--foreground));
    background: var(--accent-soft);
    padding-right: 4px;
  }
  .chip-x {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
  }
  .chip-x:hover {
    background: var(--press);
  }
  .cmd.file .cname {
    color: var(--foreground);
  }
  .cmd.file .cdesc {
    font-family: var(--font-code);
    font-size: 11.5px;
    color: var(--faint);
  }

  .hint {
    margin: -2px 0 2px;
    font-size: 12px;
    color: var(--faint);
  }

  /* Slash commands open above the composer, like the effort card. */
  .slash-pop {
    position: absolute;
    left: 0;
    right: 0;
    bottom: calc(100% + 10px);
    z-index: 26;
    max-height: min(320px, 46vh);
    overflow-y: auto;
    padding: 6px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 97%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 16px 40px -10px rgb(0 0 0 / 0.6);
    transform-origin: bottom center;
    cursor: default;
  }
  .cmd {
    display: flex;
    align-items: baseline;
    gap: 12px;
    width: 100%;
    padding: 8px 10px;
    border-radius: var(--r-sm);
    text-align: left;
    animation: cmd-in 0.3s var(--ease-out) backwards;
    animation-delay: calc(var(--i) * 18ms);
  }
  @keyframes cmd-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
  .cmd.sel {
    background: var(--press);
  }
  .cname {
    flex: none;
    font-family: var(--font-code);
    font-size: 12.5px;
    color: var(--accent);
  }
  .cdesc {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
    color: var(--text-2);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    margin-top: 6px;
    margin-left: -6px;
  }
  .spacer {
    flex: 1;
  }
  .tool {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: var(--r-sm);
    color: var(--faint);
    transition: background 0.15s, color 0.15s;
  }
  .tool:hover:not(:disabled) {
    background: var(--hover);
    color: var(--foreground);
  }
  .tool:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .ready .send:not(.busy) {
    animation: ready 0.45s var(--ease-spring);
  }
  @keyframes ready {
    40% {
      transform: scale(1.14);
    }
  }
  .send.busy {
    animation: busy-ring 1.6s ease-in-out infinite;
  }
  @keyframes busy-ring {
    50% {
      box-shadow:
        inset 0 0 0 1px var(--line-strong),
        0 0 0 5px color-mix(in oklab, var(--accent) 12%, transparent);
    }
  }

  /* Effort chip: five little bars that fill as effort rises. */
  .eff-wrap {
    position: static;
  }
  .eff-chip {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 28px;
    padding: 0 9px;
    border-radius: var(--r-sm);
    color: var(--text-2);
    font-size: 12.5px;
  }
  .eff-chip:hover,
  .eff-chip.open {
    background: var(--press);
    color: var(--foreground);
  }
  .bars {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 12px;
  }
  .bars i {
    width: 3px;
    height: calc(4px + var(--i) * 2px);
    border-radius: 2px;
    background: color-mix(in oklab, var(--foreground) 20%, transparent);
    transition:
      background 0.3s ease,
      transform 0.4s var(--ease-spring);
    transition-delay: calc(var(--i) * 30ms);
    transform-origin: bottom;
  }
  .bars i.on {
    background: color-mix(in oklab, var(--magenta) 70%, var(--red));
  }
  .eff-chip:hover .bars i.on {
    transform: scaleY(1.2);
  }
  .galaxy .bars i.on {
    background: var(--blue);
    animation: twinkle 1.4s ease-in-out infinite;
    animation-delay: calc(var(--i) * 0.12s);
  }
  @keyframes twinkle {
    50% {
      opacity: 0.45;
    }
  }
  .eff-name {
    display: inline-block;
    animation: eff-name 0.3s var(--ease-out);
  }
  .galaxy .eff-name {
    color: var(--blue);
  }
  @keyframes eff-name {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
  .eff-pop {
    position: absolute;
    bottom: calc(100% + 10px);
    left: 34px;
    z-index: 25;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 97%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 16px 40px -10px rgb(0 0 0 / 0.6);
    transform-origin: bottom left;
  }

  .send {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    color: var(--background);
    background: var(--accent);
    box-shadow: 0 4px 14px -4px color-mix(in oklab, var(--accent) 60%, transparent);
    transition: transform 0.15s var(--ease-out), background 0.15s, opacity 0.15s;
  }
  .send:active:not(:disabled) {
    transform: scale(0.94);
  }
  .send:disabled {
    cursor: default;
    color: var(--faint);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .send.busy {
    color: var(--foreground);
    background: var(--press);
    box-shadow: inset 0 0 0 1px var(--line-strong);
  }
</style>
