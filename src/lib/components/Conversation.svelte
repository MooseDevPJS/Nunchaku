<script lang="ts">
  import { tick } from "svelte";
  import { CircleAlert, Info } from "@lucide/svelte";
  import type { Chat } from "../chats.svelte";
  import { store } from "../chats.svelte";
  import { render } from "../markdown";
  import ToolRow from "./ToolRow.svelte";
  import { rise, launch, reduced, EASE_SPRING } from "../motion";
  import { menu, copyText } from "../contextmenu.svelte";
  import { Copy, PencilLine, FileText, RotateCcw, FoldVertical, LoaderCircle } from "@lucide/svelte";
  import type { Message } from "../chats.svelte";
  import { textOf, fmtTokens, stripAnsi } from "../chats.svelte";
  import { ansiToHtml } from "../ansi";
  import { Square as StopIcon, TerminalSquare } from "@lucide/svelte";

  function userMenu(m: Message) {
    return () => [
      { label: "Copy message", icon: Copy, action: () => copyText(textOf(m)) },
      { label: "Edit and resend", icon: PencilLine, disabled: store.busy, action: () => (store.prefill = textOf(m)) },
      { label: "Restore to here…", icon: RotateCcw, disabled: store.busy || m.queued, action: () => openRestore(m) },
    ];
  }

  // ---------- Restore to before a message ----------
  type Preview = Awaited<ReturnType<typeof store.previewRestore>>;
  let restoreId = $state<string | null>(null);
  let preview = $state<Preview | null>(null);
  let restoring = $state(false);
  let restoreErr = $state<string | null>(null);

  async function openRestore(m: Message) {
    restoreId = m.id;
    preview = null;
    restoreErr = null;
    const p = await store.previewRestore(chat, m);
    if (restoreId === m.id) preview = p;
  }
  async function doRestore(m: Message, what: { code: boolean; chat: boolean }) {
    restoring = true;
    restoreErr = null;
    try {
      await store.restore(chat, m, what);
      restoreId = null;
    } catch (err) {
      restoreErr = String(err).replace(/^Error: /, "");
    } finally {
      restoring = false;
    }
  }
  const base = (f: string) => {
    const root = store.project?.path?.replace(/[\\/]+$/, "");
    return root && f.startsWith(root + "/") ? f.slice(root.length + 1) : f;
  };
  function replyMenu(m: Message) {
    return () => [
      { label: "Copy reply", icon: Copy, action: () => copyText(textOf(m)) },
      {
        label: "Copy as plain text",
        icon: FileText,
        action: () => {
          const d = document.createElement("div");
          d.innerHTML = render(textOf(m));
          return copyText(d.innerText);
        },
      },
    ];
  }

  // Messages present when the chat opens cascade in (newest last, capped);
  // messages that arrive later just rise in on their own.
  let opened = $state(true);
  $effect(() => {
    chat.id;
    opened = true;
    const t = setTimeout(() => (opened = false), 700);
    return () => clearTimeout(t);
  });
  function delayFor(i: number) {
    if (!opened) return 0;
    const fromEnd = chat.messages.length - 1 - i;
    return Math.max(0, 6 - fromEnd) * 45;
  }

  /** The bubble you just sent flies up out of the composer. */
  function fly(node: HTMLElement, isLast: boolean) {
    if (!isLast || !launch.rect || reduced()) return;
    const from = launch.rect;
    launch.rect = null;
    requestAnimationFrame(() => {
      const to = node.getBoundingClientRect();
      const dx = from.left + from.width - (to.left + to.width);
      const dy = from.top - to.top;
      node.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(0.92)`, opacity: 0.2 },
          { transform: "none", opacity: 1 },
        ],
        { duration: 560, easing: EASE_SPRING },
      );
    });
  }

  let { chat }: { chat: Chat } = $props();
  let scroller: HTMLDivElement;
  let pinned = true;

  function onScroll() {
    pinned = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
  }

  // Jump to the end when a chat opens.
  $effect(() => {
    chat.id;
    pinned = true;
    tick().then(() => scroller && (scroller.scrollTop = scroller.scrollHeight));
  });

  // Follow the stream while the reader is at the bottom.
  $effect(() => {
    JSON.stringify(chat.messages.at(-1)?.parts ?? []).length;
    store.busy;
    if (pinned) tick().then(() => scroller && (scroller.scrollTop = scroller.scrollHeight));
  });

  // A search result asked to show this message: bring it into view and flash it.
  $effect(() => {
    const id = store.focus;
    if (!id || !chat.messages.some((m) => m.id === id)) return;
    pinned = false;
    setTimeout(() => {
      const el = scroller?.querySelector<HTMLElement>(`[data-mid="${id}"]`);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: reduced() ? "auto" : "smooth" });
      el.classList.remove("found");
      void el.offsetWidth;
      el.classList.add("found");
      store.focus = null;
    }, 450);
  });

  const last = $derived([...chat.messages].reverse().find((m) => !m.queued));
  const waiting = $derived(store.busy && (last?.role === "user" || (last?.role === "assistant" && last.parts.length === 0)));
  const status = $derived(store.asking[chat.id] ? "Waiting for your answer" : (store.activity[chat.id] ?? (waiting ? "Thinking" : "Working")));
</script>

<div class="scroll" bind:this={scroller} onscroll={onScroll}>
  <div class="thread">
    {#each chat.messages as m, i (m.id)}
      {@const lastMsg = i === chat.messages.length - 1}
      {#if m.role === "user"}
        {@const cmd = textOf(m).match(/^\/(\S+)([\s\S]*)$/)}
        <div class="user" data-mid={m.id} class:queued={m.queued} in:rise={{ delay: delayFor(i) }} use:menu={userMenu(m)}>
          {#each m.parts as p}
            {#if p.kind === "text"}
              <div class="bubble" use:fly={i >= chat.messages.length - 2}>{#if cmd}<span class="slash">/{cmd[1]}</span>{cmd[2]}{:else}{p.text}{/if}</div>
            {:else if p.kind === "image"}
              <img class="shot" src={p.thumb} alt={p.name ?? "Attached image"} />
            {:else if p.kind === "note"}
              <div class="unsent">{p.text}</div>
            {/if}
          {/each}
          {#if m.queued}
            <div class="qlabel" in:rise={{ y: 3 }}>Queued · Claude reads it when it's ready</div>
          {:else}
            <div class="uacts">
              <button class="uact" onclick={() => copyText(textOf(m))} title="Copy" aria-label="Copy message"><Copy size={13} strokeWidth={1.7} /></button>
              <button class="uact" onclick={() => (store.prefill = textOf(m))} disabled={store.busy} title="Edit and resend" aria-label="Edit and resend"><PencilLine size={13} strokeWidth={1.7} /></button>
              <button class="uact" onclick={() => openRestore(m)} disabled={store.busy} title="Restore to here" aria-label="Restore to before this message"><RotateCcw size={13} strokeWidth={1.7} /></button>
            </div>
          {/if}
          {#if restoreId === m.id}
            {@const chatOk = store.canRewindChat(chat, m)}
            <div class="restore" in:rise={{ y: -4, duration: 300 }} role="dialog" aria-label="Restore to before this message">
              <p class="rt">Restore to before this message</p>
              {#if !preview}
                <p class="rd"><span class="spin"><LoaderCircle size={13} strokeWidth={1.8} /></span> Checking what changed…</p>
              {:else}
                {#if preview.files.length}
                  <p class="rd">Undoes Claude's edits to {preview.files.length} {preview.files.length === 1 ? "file" : "files"} <span class="stat"><span class="add">+{preview.insertions}</span> <span class="del">−{preview.deletions}</span></span></p>
                  <ul class="files">{#each preview.files as f}<li><code>{base(f)}</code></li>{/each}</ul>
                  <p class="rd fine">Files changed by shell commands (like npm or rm) aren't tracked and stay as they are.</p>
                {:else if preview.error}
                  <p class="rd">{preview.error}</p>
                {:else}
                  <p class="rd">Claude hasn't changed any files since this message.</p>
                {/if}
                {#if !chatOk}<p class="rd">The conversation was compacted after this message, so only files can go back.</p>{/if}
                {#if restoreErr}<p class="rd err">{restoreErr}</p>{/if}
                <div class="racts">
                  {#if preview.files.length && chatOk}
                    <button class="nk-btn primary" disabled={restoring} onclick={() => doRestore(m, { code: true, chat: true })}>Restore files and chat</button>
                  {/if}
                  {#if preview.files.length}
                    <button class="nk-btn" disabled={restoring} onclick={() => doRestore(m, { code: true, chat: false })}>Files only</button>
                  {/if}
                  {#if chatOk}
                    <button class="nk-btn" class:primary={!preview.files.length} disabled={restoring} onclick={() => doRestore(m, { code: false, chat: true })}>{preview.files.length ? "Chat only" : "Restore chat"}</button>
                  {/if}
                  <button class="nk-btn quiet" onclick={() => (restoreId = null)}>Cancel</button>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {:else if m.role === "shell"}
        {#each m.parts as p}
          {#if p.kind === "shell"}
            <section class="shell" class:fail={!p.running && p.code} in:rise={{ delay: delayFor(i) }} aria-label="Command">
              <header>
                <span class="sic"><TerminalSquare size={14} strokeWidth={1.7} /></span>
                <code class="scmd">{stripAnsi(p.command)}</code>
                {#if p.hook}<span class="scode">after edits</span>{/if}
                {#if p.running}
                  <span class="spin"><LoaderCircle size={13} strokeWidth={1.8} /></span>
                  <button class="uact" onclick={() => store.stopShell(p.id)} title="Stop command" aria-label="Stop command"><StopIcon size={11} strokeWidth={0} fill="currentColor" /></button>
                {:else}
                  <span class="scode">{p.code ? `exit ${p.code}` : p.code === null ? "stopped" : "done"}</span>
                {/if}
              </header>
              {#if p.output}<pre class="sout">{@html ansiToHtml(p.output.length > 60_000 ? "…\n" + p.output.slice(-60_000) : p.output)}</pre>{/if}
              {#if !p.running}<footer>{p.shared ? "Shared with Claude" : "Claude sees this with your next message"}</footer>{/if}
            </section>
          {/if}
        {/each}
      {:else if m.parts.length || m.meta}
        <article class="assistant" data-mid={m.id} in:rise={{ delay: delayFor(i) }} use:menu={replyMenu(m)}>
          {#each m.parts as p, pi}
            {@const streaming = lastMsg && store.busy && pi === m.parts.length - 1}
            {#if p.kind === "text"}
              {#if p.text.trim()}<div class="prose" class:streaming in:rise={{ duration: 280, y: 4 }}>{@html render(p.text)}</div>{/if}
            {:else if p.kind === "tool"}
              <div in:rise={{ duration: 300, y: 6 }}><ToolRow part={p} /></div>
            {:else if p.kind === "error"}
              <div class="callout error" role="alert" in:rise><CircleAlert size={15} strokeWidth={1.8} /><span>{p.text}</span></div>
            {:else if p.kind === "note"}
              <div class="callout" in:rise><Info size={15} strokeWidth={1.8} /><span>{p.text}</span></div>
            {:else if p.kind === "compact"}
              <div class="compacted" in:rise>
                <span class="cl"></span>
                <span class="ct"><FoldVertical size={13} strokeWidth={1.7} /> {p.pre ? `Conversation compacted · ${fmtTokens(p.pre)} → ${fmtTokens(p.post)} tokens` : "Conversation compacted"}</span>
                <span class="cl"></span>
              </div>
            {/if}
          {/each}
          {#if m.meta}<div class="meta" in:rise={{ y: 2 }}>{m.meta}</div>{/if}
        </article>
      {/if}
    {/each}

    {#if store.busy}
      <div class="working" class:asks={!!store.asking[chat.id]} role="status" in:rise={{ y: 4 }}>
        <span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>
        {#key status}<span class="stxt">{status}</span>{/key}
      </div>
    {/if}
  </div>
</div>

<style>
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 8px 24px 28px;
    mask-image: linear-gradient(to bottom, transparent 0, #000 18px, #000 calc(100% - 24px), transparent 100%);
  }
  .thread {
    max-width: 760px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 22px;
    padding-top: 12px;
  }

  .user {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
  }
  .user.queued .bubble {
    opacity: 0.62;
    box-shadow: inset 0 0 0 1px var(--line-strong);
    background: transparent;
  }
  .user:global(.found) .bubble,
  .assistant:global(.found) {
    animation: found 1.6s var(--ease-out);
  }
  @keyframes found {
    0%,
    30% {
      box-shadow: 0 0 0 3px color-mix(in oklab, var(--accent) 45%, transparent);
      background-color: var(--accent-soft);
    }
  }
  .assistant:global(.found) {
    border-radius: var(--r-md);
  }
  .shot {
    max-width: min(320px, 70%);
    max-height: 240px;
    border-radius: var(--r-md);
    box-shadow: inset 0 0 0 1px var(--line), 0 8px 24px -14px rgb(0 0 0 / 0.6);
    object-fit: cover;
  }

  /* `!` commands: a terminal card, set apart from Claude's replies. */
  .shell {
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--background) 55%, transparent);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    overflow: hidden;
  }
  .shell.fail {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--red) 35%, transparent);
  }
  .shell header {
    display: flex;
    align-items: center;
    gap: 9px;
    height: 36px;
    padding: 0 8px 0 12px;
  }
  .sic {
    display: grid;
    color: var(--accent);
  }
  .scmd {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12.5px;
  }
  .scmd::before {
    content: "$ ";
    color: var(--faint);
  }
  .scode {
    font-size: 11.5px;
    color: var(--faint);
    padding-right: 4px;
  }
  .shell.fail .scode {
    color: color-mix(in oklab, var(--red) 60%, var(--foreground));
  }
  .sout {
    margin: 0;
    padding: 10px 14px;
    max-height: 360px;
    overflow: auto;
    border-top: 1px solid var(--line);
    font-size: 12px;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
    color: color-mix(in oklab, var(--foreground) 88%, transparent);
  }
  .shell footer {
    padding: 7px 12px;
    border-top: 1px solid var(--line);
    font-size: 11.5px;
    color: var(--faint);
  }

  .qlabel,
  .unsent {
    font-size: 11.5px;
    color: var(--faint);
  }
  .slash {
    color: var(--accent);
    font-family: var(--font-code);
    font-size: 0.93em;
  }

  /* Copy, edit, restore: they surface under the bubble on hover. */
  .uacts {
    position: absolute;
    top: 100%;
    right: 0;
    display: flex;
    gap: 2px;
    margin-top: -3px;
    opacity: 0;
    transform: translateY(-3px);
    transition:
      opacity 0.18s ease,
      transform 0.25s var(--ease-out);
  }
  .user:has(.restore) .uacts {
    position: static;
  }
  .user:hover .uacts,
  .uacts:focus-within {
    opacity: 1;
    transform: none;
  }
  .uact {
    display: grid;
    place-items: center;
    width: 26px;
    height: 24px;
    border-radius: 6px;
    color: var(--faint);
  }
  .uact:hover:not(:disabled) {
    color: var(--foreground);
    background: var(--hover);
  }
  .uact:disabled {
    opacity: 0.4;
    cursor: default;
  }

  .restore {
    width: min(460px, 100%);
    padding: 14px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 92%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 14px 36px -16px rgb(0 0 0 / 0.6);
    transform-origin: top right;
  }
  .rt {
    margin: 0 0 6px;
    font-weight: 600;
    font-size: 13px;
  }
  .rd {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    margin: 0 0 8px;
    color: var(--text-2);
    font-size: 12.5px;
    line-height: 1.5;
  }
  .rd.fine {
    font-size: 11.5px;
    color: var(--faint);
  }
  .rd.err {
    color: color-mix(in oklab, var(--red) 55%, var(--foreground));
  }
  .files {
    margin: 0 0 10px;
    padding: 0;
    list-style: none;
    max-height: 120px;
    overflow: auto;
  }
  .files li {
    padding: 2px 0;
    font-size: 12px;
    color: var(--text-2);
  }
  .stat {
    font-family: var(--font-code);
    font-size: 11.5px;
  }
  .add {
    color: var(--green);
  }
  .del {
    color: var(--red);
  }
  .racts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 4px;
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

  .compacted {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--faint);
    font-size: 12px;
  }
  .cl {
    flex: 1;
    height: 1px;
    background: var(--line-strong);
    transform-origin: center;
    animation: line-in 0.7s var(--ease-out);
  }
  @keyframes line-in {
    from {
      transform: scaleX(0);
    }
  }
  .ct {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .bubble {
    max-width: 78%;
    padding: 10px 14px;
    border-radius: 16px 16px 6px 16px;
    background: var(--raised);
    box-shadow: inset 0 0 0 1px var(--line);
    font-size: var(--text-size);
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .assistant {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }

  .prose {
    font-size: var(--text-size);
    line-height: 1.65;
    max-width: 72ch;
    overflow-wrap: anywhere;
  }
  .prose :global(> :first-child) {
    margin-top: 0;
  }
  .prose :global(> :last-child) {
    margin-bottom: 0;
  }
  .prose :global(p),
  .prose :global(ul),
  .prose :global(ol),
  .prose :global(pre),
  .prose :global(table),
  .prose :global(blockquote) {
    margin: 0.7em 0;
  }
  .prose :global(h1),
  .prose :global(h2),
  .prose :global(h3),
  .prose :global(h4) {
    margin: 1.3em 0 0.5em;
    font-size: 1.02em;
    font-weight: 600;
    line-height: 1.35;
  }
  .prose :global(h1) {
    font-size: 1.2em;
  }
  .prose :global(h2) {
    font-size: 1.1em;
  }
  .prose :global(ul),
  .prose :global(ol) {
    padding-left: 1.3em;
  }
  .prose :global(li) {
    margin: 0.25em 0;
  }
  .prose :global(li::marker) {
    color: var(--faint);
  }
  .prose :global(a) {
    color: var(--accent);
    text-decoration: underline;
    text-decoration-color: color-mix(in oklab, var(--accent) 40%, transparent);
    text-underline-offset: 3px;
  }
  .prose :global(strong) {
    font-weight: 600;
  }
  .prose :global(:not(pre) > code) {
    font-size: 0.88em;
    padding: 0.1em 0.38em;
    border-radius: 6px;
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .prose :global(pre) {
    padding: 12px 14px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--background) 45%, transparent);
    box-shadow: inset 0 0 0 1px var(--line);
    overflow-x: auto;
    font-size: 12.5px;
    line-height: 1.6;
  }
  .prose :global(blockquote) {
    padding: 2px 14px;
    color: var(--text-2);
    border-radius: var(--r-sm);
    background: var(--hover);
  }
  .prose :global(table) {
    border-collapse: collapse;
    font-size: 0.95em;
    display: block;
    overflow-x: auto;
  }
  .prose :global(th),
  .prose :global(td) {
    padding: 6px 12px;
    border-bottom: 1px solid var(--line);
    text-align: left;
  }
  .prose :global(th) {
    color: var(--text-2);
    font-weight: 500;
  }
  .prose :global(hr) {
    border: 0;
    border-top: 1px solid var(--line);
    margin: 1.2em 0;
  }

  .callout {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 10px 12px;
    border-radius: var(--r-md);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
    color: var(--text-2);
    font-size: 13px;
    line-height: 1.5;
    white-space: pre-wrap;
  }
  .callout :global(svg) {
    flex: none;
    margin-top: 2px;
  }
  .callout.error {
    color: color-mix(in oklab, var(--red) 40%, var(--foreground));
    background: color-mix(in oklab, var(--red) 8%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--red) 25%, transparent);
  }

  .meta {
    color: var(--faint);
    font-size: 11.5px;
  }

  /* Typing indicator: three dots hopping in a wave. */
  .working {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--text-2);
    font-size: 13px;
  }
  .dots {
    display: inline-flex;
    gap: 4px;
    padding: 7px 10px;
    border-radius: 999px;
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .stxt {
    animation: stxt 0.3s var(--ease-out);
  }
  @keyframes stxt {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
  }
  .working.asks .dots i {
    background: var(--yellow);
    animation-duration: 1.8s;
  }
  .dots i {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
    animation: hop 1.1s var(--ease-out) infinite;
  }
  .dots i:nth-child(2) {
    animation-delay: 0.14s;
  }
  .dots i:nth-child(3) {
    animation-delay: 0.28s;
  }
  @keyframes hop {
    0%,
    60%,
    100% {
      transform: translateY(0);
      opacity: 0.45;
    }
    30% {
      transform: translateY(-5px);
      opacity: 1;
    }
  }

  /* A soft caret rides the end of text while it streams. */
  .prose.streaming :global(> :last-child)::after {
    content: "";
    display: inline-block;
    width: 0.5em;
    height: 1.05em;
    margin-left: 2px;
    vertical-align: -0.15em;
    border-radius: 2px;
    background: var(--accent);
    animation: caret 1s ease-in-out infinite;
  }
  @keyframes caret {
    50% {
      opacity: 0.15;
    }
  }

  .callout.error {
    animation: nudge 0.5s var(--ease-out) 0.2s;
  }
  @keyframes nudge {
    20%,
    60% {
      transform: translateX(-4px);
    }
    40%,
    80% {
      transform: translateX(4px);
    }
  }
  .bubble {
    transition: box-shadow 0.25s;
  }
  .bubble:hover {
    box-shadow: inset 0 0 0 1px var(--line-strong);
  }
</style>
