<script lang="ts" module>
  import type { Component } from "svelte";
  export interface PaletteAction {
    id: string;
    label: string;
    hint?: string;
    shortcut?: string;
    icon?: Component<any>;
    glyph?: string; // a model id: shows its mark
    group: "Actions" | "Model" | "Effort" | "Permissions" | "Look";
    run: () => void;
  }
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { Search, MessageSquare, TextQuote, Palette } from "@lucide/svelte";
  import { store, textOf, relTime } from "../chats.svelte";
  import { appearance } from "../appearance.svelte";
  import ModelGlyph from "./ModelGlyph.svelte";
  import { pop, shrink } from "../motion";
  import { fade } from "svelte/transition";

  let { open = $bindable(false), actions }: { open?: boolean; actions: PaletteAction[] } = $props();

  let q = $state("");
  let sel = $state(0);
  let input: HTMLInputElement | undefined = $state();
  let list: HTMLDivElement | undefined = $state();

  type Row = { key: string; group: string; label: string; hint?: string; shortcut?: string; icon?: Component<any>; glyph?: string; run: () => void };

  /** Higher is better; -1 is no match. Prefix > word start > anywhere > in order. */
  function score(text: string, query: string): number {
    if (!query) return 1;
    const t = text.toLowerCase();
    const s = query.toLowerCase();
    const i = t.indexOf(s);
    if (i === 0) return 100 - t.length / 100;
    if (i > 0) return (/[\s/·:-]/.test(t[i - 1]) ? 80 : 60) - i / 100;
    let k = 0;
    for (const ch of t) if (ch === s[k]) k++;
    return k === s.length ? 20 - t.length / 100 : -1;
  }

  const rows = $derived.by((): Row[] => {
    const query = q.trim();
    const out: Row[] = [];
    // Chats by title
    const chats = store.chats
      .map((c) => ({ c, s: score(c.title, query) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s || b.c.updatedAt - a.c.updatedAt)
      .slice(0, query ? 8 : 5);
    for (const { c } of chats) {
      const p = store.projects.find((x) => x.id === c.projectId);
      out.push({ key: "chat:" + c.id, group: "Chats", label: c.title, hint: `${p?.name ?? ""} · ${relTime(c.updatedAt)}`, icon: MessageSquare, run: () => (store.activeId = c.id) });
    }
    // Words inside messages, across every chat
    if (query.length >= 2) {
      const ql = query.toLowerCase();
      let n = 0;
      outer: for (const c of [...store.chats].sort((a, b) => b.updatedAt - a.updatedAt))
        for (const m of c.messages) {
          const text = textOf(m);
          const i = text.toLowerCase().indexOf(ql);
          if (i < 0) continue;
          const a = Math.max(0, i - 36);
          const snip = (a ? "…" : "") + text.slice(a, i + ql.length + 60).replace(/\s+/g, " ") + (i + ql.length + 60 < text.length ? "…" : "");
          out.push({
            key: "msg:" + m.id,
            group: "In messages",
            label: snip,
            hint: c.title,
            icon: TextQuote,
            run: () => {
              store.activeId = c.id;
              store.focus = m.id;
            },
          });
          if (++n >= 12) break outer;
        }
    }
    for (const a of actions) {
      const s = score(`${a.label} ${a.hint ?? ""}`, query);
      if (s >= 0 && (query || a.group === "Actions")) out.push({ key: "act:" + a.id, group: a.group, label: a.label, hint: a.hint, shortcut: a.shortcut, icon: a.icon, glyph: a.glyph, run: a.run });
    }
    if (query) {
      for (const t of [appearance.live, ...appearance.custom, ...appearance.builtins]) {
        if (score(`theme ${t.name}`, query) < 0) continue;
        out.push({ key: "theme:" + t.id, group: "Themes", label: t.name, hint: t.id === appearance.activeId ? "current" : "theme", icon: Palette, run: () => appearance.select(t.id) });
      }
    }
    return out;
  });

  // Rows arrive grouped; headings render where the group changes.
  $effect(() => {
    q;
    sel = 0;
  });
  $effect(() => {
    if (open) {
      q = "";
      tick().then(() => input?.focus());
    }
  });
  $effect(() => {
    list?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  });

  function run(r: Row) {
    open = false;
    r.run();
  }
  function key(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (rows.length) sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
    } else if (e.key === "Enter" && rows[sel]) {
      e.preventDefault();
      run(rows[sel]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      open = false;
    }
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="scrim" onclick={() => (open = false)} transition:fade={{ duration: 160 }}></div>
  <div class="palette" role="dialog" aria-label="Command palette" in:pop={{ y: -10, from: 0.97 }} out:shrink>
    <div class="field">
      <Search size={16} strokeWidth={1.7} />
      <input
        bind:this={input}
        bind:value={q}
        onkeydown={key}
        placeholder="Search chats and messages, or type a command…"
        aria-label="Search"
        role="combobox"
        aria-expanded="true"
        aria-controls="nk-cmdk"
        aria-activedescendant={rows[sel] ? `nk-cmdk-${sel}` : undefined}
      />
      <kbd>Esc</kbd>
    </div>
    <div class="list" id="nk-cmdk" role="listbox" bind:this={list}>
      {#each rows as r, i (r.key)}
        {#if i === 0 || rows[i - 1].group !== r.group}<div class="group">{r.group}</div>{/if}
        <button
          class="row"
          class:sel={i === sel}
          id="nk-cmdk-{i}"
          role="option"
          tabindex="-1"
          aria-selected={i === sel}
          data-i={i}
          onpointermove={() => (sel = i)}
          onclick={() => run(r)}
        >
          <span class="ic">
            {#if r.glyph}<ModelGlyph model={r.glyph} size={15} />
            {:else if r.icon}{@const Icon = r.icon}<Icon size={15} strokeWidth={1.7} />{/if}
          </span>
          <span class="lbl">{r.label}</span>
          {#if r.hint}<span class="hint">{r.hint}</span>{/if}
          {#if r.shortcut}<kbd>{r.shortcut}</kbd>{/if}
        </button>
      {:else}
        <p class="none">Nothing matches “{q}”.</p>
      {/each}
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 90;
    background: color-mix(in oklab, var(--background) 35%, transparent);
  }
  .palette {
    position: fixed;
    top: 14vh;
    left: 50%;
    z-index: 91;
    width: min(620px, calc(100vw - 48px));
    translate: -50% 0;
    display: flex;
    flex-direction: column;
    max-height: 62vh;
    border-radius: var(--r-lg);
    background: color-mix(in oklab, var(--surface) 97%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 30px 80px -20px rgb(0 0 0 / 0.75);
    overflow: hidden;
    transform-origin: top center;
  }
  .field {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 14px 0 16px;
    height: 52px;
    border-bottom: 1px solid var(--line);
    color: var(--faint);
  }
  input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    outline: 0;
    background: transparent;
    font-size: 14.5px;
    color: var(--foreground);
    caret-color: var(--accent);
  }
  input::placeholder {
    color: var(--faint);
  }
  kbd {
    padding: 2px 6px;
    border-radius: 6px;
    font-size: 11px;
    color: var(--faint);
    box-shadow: inset 0 0 0 1px var(--line-strong);
  }
  .list {
    overflow-y: auto;
    padding: 6px;
  }
  .group {
    padding: 10px 10px 4px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--faint);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 36px;
    padding: 6px 10px;
    border-radius: var(--r-sm);
    text-align: left;
    font-size: 13px;
  }
  .row.sel {
    background: var(--press);
  }
  .ic {
    display: grid;
    place-items: center;
    width: 18px;
    flex: none;
    color: var(--faint);
  }
  .row.sel .ic {
    color: var(--foreground);
  }
  .lbl {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hint {
    flex: none;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    color: var(--faint);
  }
  .none {
    margin: 18px 12px;
    font-size: 13px;
    color: var(--faint);
  }
</style>
