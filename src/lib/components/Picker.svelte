<script lang="ts">
  import { ChevronDown, Check } from "@lucide/svelte";
  import { pop, shrink } from "../motion";
  import type { Snippet } from "svelte";

  type Item = { id: string; name: string; note?: string };
  let {
    items,
    value,
    label,
    onpick,
    up = false,
    ghost = false,
    title,
    glyph,
  }: {
    items: readonly Item[];
    value: string;
    label: string;
    onpick: (id: string) => void;
    up?: boolean;
    ghost?: boolean;
    title?: string;
    /** Optional mark drawn before each item's name (and in the trigger). */
    glyph?: Snippet<[string]>;
  } = $props();

  let open = $state(false);
  let root: HTMLDivElement;

  function pick(id: string) {
    onpick(id);
    open = false;
  }
  function outside(e: PointerEvent) {
    if (open && !root.contains(e.target as Node)) open = false;
  }
  function key(e: KeyboardEvent) {
    if (open && e.key === "Escape") {
      e.stopPropagation();
      open = false;
    }
  }
</script>

<svelte:window onpointerdown={outside} onkeydown={key} />

<div class="picker" bind:this={root}>
  <button type="button" class="trigger" class:ghost class:open onclick={() => (open = !open)} aria-haspopup="listbox" aria-expanded={open} {title}>
    {#key label}{#if glyph}<span class="lbl g">{@render glyph(value)}</span>{/if}<span class="lbl">{label}</span>{/key}
    <ChevronDown size={14} strokeWidth={1.8} />
  </button>

  {#if open}
    <div class="menu" class:up role="listbox" aria-label={title ?? label} in:pop={{ y: up ? 6 : -6 }} out:shrink>
      {#each items as m, i (m.id)}
        <button type="button" class="opt" role="option" aria-selected={m.id === value} onclick={() => pick(m.id)} style="--i: {i}">
          {#if glyph}<span class="og">{@render glyph(m.id)}</span>{/if}
          <span class="txt">
            <span class="n">{m.name}</span>
            {#if m.note}<span class="d">{m.note}</span>{/if}
          </span>
          {#if m.id === value}<span class="ck"><Check size={14} strokeWidth={2} /></span>{/if}
        </button>
      {/each}
    </div>
  {/if}
</div>

<style>
  .picker {
    position: relative;
  }
  .lbl.g {
    display: grid;
  }
  .og {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    margin: 1px 2px 0 -2px;
    border-radius: var(--r-sm);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .lbl {
    display: inline-block;
    animation: lbl 0.35s var(--ease-out);
  }
  @keyframes lbl {
    from {
      opacity: 0;
      transform: translateY(5px);
    }
  }
  .trigger {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 30px;
    padding: 0 10px 0 12px;
    border-radius: 999px;
    color: var(--foreground);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
    font-weight: 500;
    white-space: nowrap;
    transition: background 0.15s, color 0.15s;
  }
  .trigger.ghost {
    height: 28px;
    padding: 0 8px;
    background: transparent;
    box-shadow: none;
    color: var(--text-2);
    font-weight: 400;
    font-size: 12.5px;
    border-radius: var(--r-sm);
    gap: 5px;
  }
  .trigger :global(svg) {
    color: var(--faint);
    transition: transform 0.2s var(--ease-out);
  }
  .trigger:hover,
  .trigger.open {
    background: var(--press);
    color: var(--foreground);
  }
  .trigger.open :global(svg) {
    transform: rotate(180deg);
  }

  .menu {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    z-index: 20;
    width: 260px;
    padding: 5px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 92%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 12px 32px -8px rgb(0 0 0 / 0.55);
    transform-origin: top left;
  }
  .menu.up {
    top: auto;
    bottom: calc(100% + 6px);
    transform-origin: bottom left;
  }
  .opt {
    animation: opt-in 0.32s var(--ease-out) backwards;
    animation-delay: calc(var(--i) * 30ms + 40ms);
  }
  @keyframes opt-in {
    from {
      opacity: 0;
      transform: translateX(-6px);
    }
  }
  .ck {
    display: grid;
    animation: ck 0.4s var(--ease-spring);
  }
  @keyframes ck {
    from {
      transform: scale(0) rotate(-45deg);
    }
  }
  .opt .n {
    transition: transform 0.25s var(--ease-out);
  }
  .opt:hover .n {
    transform: translateX(2px);
  }
  .opt {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border-radius: var(--r-sm);
    text-align: left;
    color: var(--accent);
  }
  .opt:hover {
    background: var(--hover);
  }
  .txt {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .n {
    color: var(--foreground);
    font-weight: 500;
  }
  .d {
    color: var(--faint);
    font-size: 12px;
    line-height: 1.4;
  }
</style>
