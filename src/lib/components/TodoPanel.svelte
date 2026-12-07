<script lang="ts">
  import { ChevronDown, Check, Circle, LoaderCircle } from "@lucide/svelte";
  import { store, type Chat } from "../chats.svelte";
  import { rise } from "../motion";

  let { chat }: { chat: Chat } = $props();

  type Item = { id: string; content: string; active?: string; status: string };

  /**
   * Claude's task list, rebuilt from its tool calls: TodoWrite sends the whole
   * list each time; TaskCreate / TaskUpdate change one item at a time.
   */
  const items = $derived.by(() => {
    let list: Item[] = [];
    for (const m of chat.messages)
      for (const p of m.parts) {
        if (p.kind !== "tool") continue;
        const i = p.input ?? {};
        if (p.name === "TodoWrite" && Array.isArray(i.todos)) {
          list = i.todos.map((t: any, k: number) => ({ id: String(k), content: t.content, active: t.activeForm, status: t.status }));
        } else if (p.name === "TaskCreate" && i.subject) {
          const id = p.result?.match(/#(\d+)/)?.[1] ?? String(list.length + 1);
          list.push({ id, content: i.subject, active: i.activeForm, status: "pending" });
        } else if (p.name === "TaskUpdate" && i.taskId != null) {
          const t = list.find((x) => x.id === String(i.taskId));
          if (!t) continue;
          if (i.status === "deleted") list = list.filter((x) => x !== t);
          else {
            if (i.status) t.status = i.status;
            if (i.subject) t.content = i.subject;
          }
        }
      }
    return list;
  });
  const done = $derived(items.filter((t) => t.status === "completed").length);
  const working = $derived(!!store.running[chat.id]);
  const show = $derived(items.length > 0 && (working || done < items.length));
  let open = $state(true);
  const current = $derived(items.find((t) => t.status === "in_progress"));
</script>

{#if show}
  <div class="todo" in:rise={{ y: -6 }}>
    <button class="head" onclick={() => (open = !open)} aria-expanded={open}>
      <span class="ring" style="--p: {(done / items.length) * 100}%"></span>
      <span class="lbl">{current ? (current.active ?? current.content) : done === items.length ? "All tasks done" : "Tasks"}</span>
      <span class="count">{done}/{items.length}</span>
      <span class="chev" class:open><ChevronDown size={14} strokeWidth={1.8} /></span>
    </button>
    <div class="fold" class:open>
      <ul>
        {#each items as t, i (t.id + t.content)}
          <li class={t.status} style="--i: {i}">
            <span class="st">
              {#if t.status === "completed"}<span class="ck"><Check size={12} strokeWidth={2.4} /></span>
              {:else if t.status === "in_progress"}<span class="spin"><LoaderCircle size={13} strokeWidth={2} /></span>
              {:else}<Circle size={12} strokeWidth={1.8} />{/if}
            </span>
            <span class="tx">{t.content}</span>
          </li>
        {/each}
      </ul>
    </div>
  </div>
{/if}

<style>
  .todo {
    max-width: 760px;
    width: calc(100% - 48px);
    margin: 4px auto 0;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 85%, transparent);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 10px 28px -18px rgb(0 0 0 / 0.6);
    position: relative;
    z-index: 2;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    height: 38px;
    padding: 0 12px;
    text-align: left;
    font-size: 12.5px;
  }
  .ring {
    flex: none;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: conic-gradient(var(--accent) var(--p), color-mix(in oklab, var(--foreground) 14%, transparent) 0);
    mask: radial-gradient(circle, transparent 3.5px, #000 4px);
    transition: --p 0.6s var(--ease-out);
  }
  .lbl {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    font-variant-numeric: tabular-nums;
    color: var(--faint);
  }
  .chev {
    display: grid;
    color: var(--faint);
    transition: transform 0.35s var(--ease-spring);
  }
  .chev.open {
    transform: rotate(180deg);
  }
  .fold {
    display: grid;
    grid-template-rows: 0fr;
    transition: grid-template-rows 0.34s var(--ease-out);
  }
  .fold.open {
    grid-template-rows: 1fr;
  }
  ul {
    min-height: 0;
    overflow: hidden;
    margin: 0;
    padding: 0 12px;
    list-style: none;
  }
  .fold.open ul {
    padding-bottom: 10px;
  }
  li {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 4px 0;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--text-2);
    animation: li-in 0.35s var(--ease-out) backwards;
    animation-delay: calc(var(--i) * 30ms);
  }
  @keyframes li-in {
    from {
      opacity: 0;
      transform: translateX(-6px);
    }
  }
  li.in_progress {
    color: var(--foreground);
  }
  li.completed .tx {
    color: var(--faint);
    text-decoration: line-through;
    text-decoration-color: color-mix(in oklab, var(--faint) 60%, transparent);
  }
  .st {
    display: grid;
    place-items: center;
    width: 14px;
    height: 18px;
    color: var(--faint);
  }
  .ck {
    display: grid;
    place-items: center;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    color: var(--background);
    background: var(--green);
    animation: ck 0.45s var(--ease-spring);
  }
  @keyframes ck {
    from {
      transform: scale(0.3);
    }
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
</style>
