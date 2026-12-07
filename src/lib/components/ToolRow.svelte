<script lang="ts">
  import { ChevronRight, FileText, Terminal, FilePen, Search, Globe, ListTodo, Bot, Wrench, FilePlus, LoaderCircle } from "@lucide/svelte";
  import type { Part } from "../chats.svelte";
  import { store } from "../chats.svelte";
  import { menu, copyText } from "../contextmenu.svelte";
  import { Copy as CopyIcon, ChevronsUpDown, ClipboardList, MessageCircleQuestionMark, ShieldQuestionMark, Check } from "@lucide/svelte";
  import { render } from "../markdown";
  import { ansiToHtml, hasAnsi } from "../ansi";
  import ToolRow from "./ToolRow.svelte";
  import { rise } from "../motion";

  function toolMenu() {
    const i = part.input ?? {};
    const path = i.file_path ?? i.notebook_path ?? i.path;
    return [
      ...(part.name === "Bash" && i.command ? [{ label: "Copy command", icon: CopyIcon, action: () => copyText(i.command) }] : []),
      ...(path ? [{ label: "Copy file path", icon: CopyIcon, action: () => copyText(path) }] : []),
      ...(view.diff ? [{ label: "Copy new text", icon: CopyIcon, action: () => copyText(view.diff!.filter((l) => l.type !== "del").map((l) => l.text).join("\n")) }] : []),
      ...(part.result ? [{ label: "Copy output", icon: CopyIcon, action: () => copyText(part.result!) }] : []),
      ...(expandable ? ["sep" as const, { label: open ? "Collapse" : "Expand", icon: ChevronsUpDown, action: () => ((touched = true), (open = !open)) }] : []),
    ];
  }

  type DiffLine = { type: "add" | "del" | "ctx"; text: string };
  let { part, nested = false }: { part: Extract<Part, { kind: "tool" }>; nested?: boolean } = $props();

  // Sub-agents run in the background: their row stays live until the task ends.
  const isAgent = $derived(part.name === "Agent" || part.name === "Task");
  const working = $derived(!part.done || part.task?.status === "running");
  const kids = $derived(part.children ?? []);

  // ---------- Permission prompt ----------
  const ask = $derived(part.ask);
  const isPlan = $derived(part.name === "ExitPlanMode");
  const isQuestion = $derived(part.name === "AskUserQuestion");
  let denying = $state(false);
  let denyMsg = $state("");
  let picks = $state<Record<string, string[]>>({});

  /** "Always allow" names what it will remember, from Claude Code's own suggestion. */
  const always = $derived.by(() => {
    const s = ask?.suggestions?.[0];
    if (!s) return null;
    if (s.type === "addRules" || s.type === "replaceRules") {
      const r = s.rules?.[0];
      const scope = s.destination === "session" ? "this session" : "in this project";
      if (r?.ruleContent) return { label: `Always allow ${r.ruleContent}`, title: `Remembers ${r.toolName}(${r.ruleContent}) ${scope}` };
      return { label: `Always allow ${r?.toolName ?? part.name}`, title: `Remembers ${r?.toolName ?? part.name} ${scope}` };
    }
    if (s.type === "setMode" && s.mode === "acceptEdits") return { label: "Allow all edits", title: "Switches this chat to Edits only" };
    if (s.type === "addDirectories") return { label: "Allow this folder", title: `Gives access to ${s.directories?.join(", ")}` };
    return null;
  });

  function answer(how: "allow" | "always" | "deny") {
    const chat = store.active;
    if (!chat) return;
    if (how === "always" && ask?.suggestions?.[0]?.type === "setMode") store.mode = ask.suggestions[0].mode;
    store.answer(chat, part, how, { message: denyMsg });
    denying = false;
  }

  const questions = $derived<any[]>(isQuestion ? (ask?.input?.questions ?? []) : []);
  function pick(q: any, label: string) {
    const cur = picks[q.question] ?? [];
    picks[q.question] = q.multiSelect ? (cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label]) : [label];
  }
  const allPicked = $derived(questions.every((q) => (picks[q.question] ?? []).length));
  function sendAnswers() {
    const chat = store.active;
    if (!chat) return;
    const answers = Object.fromEntries(questions.map((q) => [q.question, (picks[q.question] ?? []).join(", ")]));
    store.answer(chat, part, "allow", { answers });
  }

  const ANSWERED: Record<string, string> = { allowed: "approved", always: "always allowed", denied: "denied", cancelled: "not answered" };

  const ICONS: Record<string, typeof FileText> = {
    Read: FileText,
    Bash: Terminal,
    Edit: FilePen,
    MultiEdit: FilePen,
    Write: FilePlus,
    NotebookEdit: FilePen,
    Grep: Search,
    Glob: Search,
    WebFetch: Globe,
    WebSearch: Globe,
    TodoWrite: ListTodo,
    Task: Bot,
    Agent: Bot,
    ExitPlanMode: ClipboardList,
    AskUserQuestion: MessageCircleQuestionMark,
  };

  /** Paths inside the project read relative to it. */
  function rel(p: string | undefined) {
    if (!p) return "";
    const root = store.project?.path?.replace(/[\\/]+$/, "");
    if (root && p.startsWith(root + "/")) return p.slice(root.length + 1);
    return p;
  }

  function lines(s: string | undefined, type: DiffLine["type"]): DiffLine[] {
    return (s ?? "").split("\n").map((text) => ({ type, text }));
  }

  const view = $derived.by(() => {
    const i = part.input ?? {};
    const n = part.name;
    let target = "";
    let diff: DiffLine[] | null = null;
    switch (n) {
      case "Read":
      case "NotebookEdit":
        target = rel(i.file_path ?? i.notebook_path);
        break;
      case "Write":
        target = rel(i.file_path);
        diff = i.content ? lines(i.content, "add").slice(0, 400) : null;
        break;
      case "Edit":
        target = rel(i.file_path);
        if (i.old_string != null || i.new_string != null) diff = [...lines(i.old_string, "del"), ...lines(i.new_string, "add")];
        break;
      case "MultiEdit":
        target = rel(i.file_path);
        diff = (i.edits ?? []).flatMap((e: any, k: number) => [
          ...(k ? [{ type: "ctx" as const, text: "⋯" }] : []),
          ...lines(e.old_string, "del"),
          ...lines(e.new_string, "add"),
        ]);
        break;
      case "Bash":
        target = i.command ?? "";
        break;
      case "Grep":
        target = `${i.pattern ?? ""}${i.path ? "  in " + rel(i.path) : ""}`;
        break;
      case "Glob":
        target = i.pattern ?? "";
        break;
      case "WebFetch":
        target = i.url ?? "";
        break;
      case "WebSearch":
        target = i.query ?? "";
        break;
      case "TodoWrite":
        target = `${(i.todos ?? []).length} items`;
        break;
      case "Task":
      case "Agent":
        target = [i.subagent_type, i.description].filter(Boolean).join(" · ");
        break;
      case "ExitPlanMode":
        target = "Plan ready for review";
        break;
      case "AskUserQuestion":
        target = (i.questions ?? [])[0]?.question ?? "";
        break;
      default: {
        const first = Object.values(i).find((v) => typeof v === "string") as string | undefined;
        target = first ?? "";
      }
    }
    const todo =
      n === "TodoWrite"
        ? (i.todos ?? []).map((t: any) => `${t.status === "completed" ? "✓" : t.status === "in_progress" ? "›" : "·"} ${t.content}`).join("\n")
        : null;
    // An agent's useful output is its final summary, not the launch receipt.
    let agentOut = (n === "Agent" || n === "Task") ? (part.task?.summary ?? (part.task ? null : part.result)) : undefined;
    // Its last message is usually the summary itself: show it once.
    if (agentOut && (part.children ?? []).some((k) => k.kind === "text" && k.text.trim() === agentOut!.trim())) agentOut = null;
    const detail = todo ?? (diff ? null : (agentOut !== undefined ? agentOut : part.result)?.trim() || null);
    return {
      icon: ICONS[n] ?? Wrench,
      verb: n.startsWith("mcp__") ? n.split("__").slice(1).join(" · ") : n === "ExitPlanMode" ? "Plan" : n === "AskUserQuestion" ? "Question" : n,
      target: target.split("\n")[0],
      diff,
      detail: detail && detail.length > 6000 ? detail.slice(0, 6000) + "\n…" : detail,
      added: diff?.filter((l) => l.type === "add").length ?? 0,
      removed: diff?.filter((l) => l.type === "del").length ?? 0,
    };
  });

  let open = $state(false);
  let touched = false;
  $effect(() => {
    // Diffs start open; output stays folded. Errors open so they're seen.
    if (!touched) open = !!view.diff || !!part.isError;
  });
  const expandable = $derived(!!(view.diff || view.detail || kids.length));
</script>

<div class="tool" class:nested class:open class:err={part.isError} class:running={working && ask?.state !== "pending"} class:asking={ask?.state === "pending"} use:menu={toolMenu}>
  <button
    class="head no-press"
    onclick={() => {
      touched = true;
      if (expandable) open = !open;
    }}
    aria-expanded={expandable ? open : undefined}
    disabled={!expandable}
  >
    <span class="ic">
      {#if working && ask?.state !== "pending"}
        <span class="spin"><LoaderCircle size={14} strokeWidth={1.8} /></span>
      {:else}
        {@const Icon = view.icon}<span class="done-pop"><Icon size={14} strokeWidth={1.6} /></span>
      {/if}
    </span>
    <span class="verb">{view.verb}</span>
    <code class="target">{view.target}</code>
    {#if view.diff && (view.added || view.removed)}
      <span class="stat"><span class="add">+{view.added}</span> <span class="del">−{view.removed}</span></span>
    {/if}
    {#if isAgent && part.task}
      <span class="badge answered">{part.task.status === "running" ? (part.task.toolUses ? `${part.task.toolUses} tools` : "working") : part.task.status}</span>
    {/if}
    {#if ask && ask.state !== "pending"}<span class="badge answered" class:no={ask.state === "denied"}>{ANSWERED[ask.state]}</span>
    {:else if part.isError}<span class="badge">failed</span>{/if}
    {#if expandable}<span class="chev"><ChevronRight size={13} strokeWidth={1.8} /></span>{/if}
  </button>

  {#if isAgent && working && part.task?.progress}
    <p class="progress">{part.task.progress}</p>
  {/if}

  {#if ask?.state === "pending"}
    <div class="ask" in:rise={{ y: 6, duration: 320 }} role="group" aria-label="Claude needs your permission">
      {#if isQuestion}
        {#each questions as q}
          <div class="q">
            <p class="qtext">{q.question}</p>
            <div class="opts">
              {#each q.options ?? [] as o}
                {@const on = (picks[q.question] ?? []).includes(o.label)}
                <button type="button" class="opt" class:on onclick={() => pick(q, o.label)} title={o.description}>
                  {#if on}<Check size={13} strokeWidth={2.2} />{/if}{o.label}
                </button>
              {/each}
            </div>
          </div>
        {/each}
        <div class="acts">
          <button class="nk-btn primary" disabled={!allPicked} onclick={sendAnswers}>Send answer</button>
          <button class="nk-btn quiet" onclick={() => answer("deny")}>Skip</button>
        </div>
      {:else}
        {#if isPlan && ask.input?.plan}
          <div class="plan">{@html render(ask.input.plan)}</div>
        {:else if part.name === "Bash" && ask.input?.command && (ask.input.command.length > 70 || ask.input.command.includes("\n"))}
          <pre class="cmd">{ask.input.command}</pre>
        {/if}
        <p class="why"><ShieldQuestionMark size={14} strokeWidth={1.7} />{isPlan ? "Claude wants to start working on this plan." : ask.reason || `Claude wants to use ${part.name}.`}</p>
        {#if denying}
          <form class="deny" onsubmit={(e) => (e.preventDefault(), answer("deny"))}>
            <!-- svelte-ignore a11y_autofocus -->
            <input bind:value={denyMsg} placeholder={isPlan ? "What should change in the plan?" : "Tell Claude what to do instead (optional)"} autofocus onkeydown={(e) => e.key === "Escape" && (e.stopPropagation(), (denying = false))} />
            <button class="nk-btn danger" type="submit">{isPlan ? "Send feedback" : "Deny"}</button>
            <button class="nk-btn quiet" type="button" onclick={() => (denying = false)}>Back</button>
          </form>
        {:else}
          <div class="acts">
            <button class="nk-btn primary" onclick={() => answer("allow")}>{isPlan ? "Approve plan" : "Allow once"}</button>
            {#if always}<button class="nk-btn" onclick={() => answer("always")} title={always.title}><span class="al">{always.label}</span></button>{/if}
            <button class="nk-btn quiet" onclick={() => (denying = true)}>{isPlan ? "Keep planning" : "Deny"}</button>
          </div>
        {/if}
      {/if}
    </div>
  {/if}

  {#if expandable}
    <div class="fold" class:open>
      <div class="fold-in">
        {#if kids.length}
          <div class="kids">
            {#each kids as k}
              {#if k.kind === "tool"}<ToolRow part={k} nested />
              {:else if k.kind === "text"}<p class="ktext">{k.text}</p>{/if}
            {/each}
          </div>
        {/if}
        {#if view.diff}
          <pre class="diff">{#each view.diff as l, li}<span class="ln {l.type}" style="--i: {Math.min(li, 24)}"><span class="sig">{l.type === "add" ? "+" : l.type === "del" ? "−" : " "}</span>{l.text}</span>{/each}</pre>
        {:else if view.detail}
          {#if part.name === "Bash" && hasAnsi(view.detail)}<pre class="out">{@html ansiToHtml(view.detail)}</pre>
          {:else}<pre class="out">{view.detail}</pre>{/if}
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .tool {
    border-radius: var(--r-md);
    box-shadow: inset 0 0 0 1px var(--line);
    background: color-mix(in oklab, var(--background) 30%, transparent);
    overflow: hidden;
  }
  .tool.nested {
    background: transparent;
  }
  .tool.nested .head {
    height: 30px;
  }
  .kids {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px 10px 30px;
    border-top: 1px solid var(--line);
  }
  .ktext {
    margin: 2px 2px;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-2);
    white-space: pre-wrap;
    user-select: text;
  }
  .progress {
    margin: 0;
    padding: 0 14px 10px 30px;
    font-size: 12px;
    color: var(--faint);
    animation: breathe 1.6s ease-in-out infinite;
  }
  @keyframes breathe {
    50% {
      opacity: 0.55;
    }
  }
  .tool.err {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--red) 30%, transparent);
  }
  .head {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    height: 36px;
    padding: 0 12px;
    text-align: left;
    color: var(--text-2);
    font-size: 12.5px;
    transition: background 0.15s;
  }
  .head:not(:disabled):hover {
    background: var(--hover);
  }
  .head:disabled {
    cursor: default;
  }
  .ic {
    display: grid;
    color: var(--faint);
  }
  .spin {
    display: grid;
    color: var(--accent);
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .verb {
    color: var(--foreground);
    font-weight: 500;
    white-space: nowrap;
  }
  .target {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    color: var(--text-2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .stat {
    font-family: var(--font-code);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .add {
    color: var(--green);
  }
  .del {
    color: var(--red);
  }
  .badge {
    font-size: 11px;
    color: var(--red);
  }
  .badge.answered {
    color: var(--faint);
    animation: badge-in 0.4s var(--ease-spring);
  }
  .badge.answered.no {
    color: color-mix(in oklab, var(--red) 60%, var(--foreground));
  }
  @keyframes badge-in {
    from {
      opacity: 0;
      transform: scale(0.7);
    }
  }

  /* ---------- Permission prompt ---------- */
  .tool.asking {
    box-shadow:
      inset 0 0 0 1px color-mix(in oklab, var(--yellow) 45%, transparent),
      0 8px 28px -16px color-mix(in oklab, var(--yellow) 50%, transparent);
    background: color-mix(in oklab, var(--yellow) 5%, color-mix(in oklab, var(--background) 30%, transparent));
  }
  .tool.asking .ic {
    color: var(--yellow);
  }
  .ask {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 4px 14px 14px;
  }
  .why {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    margin: 0;
    color: var(--text-2);
    font-size: 12.5px;
    line-height: 1.5;
  }
  .why :global(svg) {
    flex: none;
    margin-top: 2px;
    color: var(--yellow);
  }
  .cmd {
    margin: 0;
    padding: 9px 12px;
    max-height: 180px;
    border: 0;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 55%, transparent);
    box-shadow: inset 0 0 0 1px var(--line);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .plan {
    max-height: 340px;
    overflow: auto;
    padding: 2px 12px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 40%, transparent);
    box-shadow: inset 0 0 0 1px var(--line);
    font-size: 13px;
    line-height: 1.6;
    user-select: text;
  }
  .plan :global(h1),
  .plan :global(h2),
  .plan :global(h3) {
    font-size: 1.02em;
    margin: 0.9em 0 0.4em;
  }
  .plan :global(ul),
  .plan :global(ol) {
    padding-left: 1.3em;
  }
  .acts,
  .deny {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
  .acts .nk-btn {
    animation: act-in 0.42s var(--ease-spring) backwards;
  }
  .acts .nk-btn:nth-child(2) {
    animation-delay: 50ms;
  }
  .acts .nk-btn:nth-child(3) {
    animation-delay: 100ms;
  }
  @keyframes act-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.96);
    }
  }
  .al {
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .deny input {
    flex: 1;
    min-width: 200px;
    height: 30px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 50%, transparent);
    box-shadow: inset 0 0 0 1px var(--line-strong);
    font-size: 12.5px;
    outline: none;
  }
  .deny input:focus {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 50%, transparent);
  }
  .q {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .qtext {
    margin: 0;
    font-size: 13px;
  }
  .opts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .opt {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: 999px;
    font-size: 12.5px;
    color: var(--text-2);
    box-shadow: inset 0 0 0 1px var(--line-strong);
  }
  .opt:hover {
    color: var(--foreground);
    background: var(--hover);
  }
  .opt.on {
    color: var(--foreground);
    background: var(--accent-soft);
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 50%, transparent);
  }
  .chev {
    display: grid;
    color: var(--faint);
    transition: transform 0.2s var(--ease-out);
  }
  .open .chev {
    transform: rotate(90deg);
  }
  .chev {
    transition: transform 0.35s var(--ease-spring) !important;
  }

  /* Body opens by animating its real height. */
  .fold {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.34s var(--ease-out);
  }
  .fold.open {
    grid-template-rows: 1fr;
  }
  .fold-in {
    min-height: 0;
    overflow: hidden;
  }
  .fold:not(.open) pre {
    opacity: 0;
    transform: translateY(-6px);
  }
  .fold pre {
    transition:
      opacity 0.25s ease,
      transform 0.34s var(--ease-out);
  }
  .fold.open .ln {
    animation: ln-in 0.36s var(--ease-out) backwards;
    animation-delay: calc(var(--i) * 14ms);
  }
  @keyframes ln-in {
    from {
      opacity: 0;
      transform: translateX(-8px);
    }
  }

  .done-pop {
    display: grid;
    animation: done 0.45s var(--ease-spring);
  }
  @keyframes done {
    0% {
      transform: scale(0.3) rotate(-30deg);
      opacity: 0;
    }
  }
  .tool {
    transition: box-shadow 0.3s ease, background 0.3s ease;
  }
  .running {
    box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--accent) 35%, transparent);
    background:
      linear-gradient(100deg, transparent 30%, color-mix(in oklab, var(--accent) 7%, transparent) 50%, transparent 70%) 0 0 / 250% 100%,
      color-mix(in oklab, var(--background) 30%, transparent);
    animation: sheen 1.6s linear infinite;
  }
  @keyframes sheen {
    from {
      background-position: 150% 0, 0 0;
    }
    to {
      background-position: -100% 0, 0 0;
    }
  }
  .head:not(:disabled):hover .ic {
    transform: scale(1.12);
  }
  .ic {
    transition: transform 0.3s var(--ease-spring);
  }

  pre {
    margin: 0;
    padding: 10px 0;
    max-height: 420px;
    overflow: auto;
    border-top: 1px solid var(--line);
    font-size: 12px;
    line-height: 1.6;
  }
  .out {
    padding: 10px 14px;
    color: var(--text-2);
    white-space: pre-wrap;
    word-break: break-word;
  }
  .ln {
    display: block;
    padding: 0 14px;
    min-height: 1.6em;
    white-space: pre;
  }
  .sig {
    display: inline-block;
    width: 1.6em;
    color: var(--faint);
    user-select: none;
  }
  .ln.add {
    background: color-mix(in oklab, var(--green) 7%, transparent);
    color: color-mix(in oklab, var(--green) 30%, var(--foreground));
  }
  .ln.add .sig {
    color: var(--green);
  }
  .ln.del {
    background: color-mix(in oklab, var(--red) 8%, transparent);
    color: color-mix(in oklab, var(--red) 30%, var(--foreground));
  }
  .ln.del .sig {
    color: var(--red);
  }
  .ln.ctx {
    color: var(--faint);
  }
</style>
