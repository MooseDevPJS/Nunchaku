<script lang="ts">
  import { tick } from "svelte";
  import { contextMenu, buildMenu } from "../contextmenu.svelte";
  import { pop, shrink } from "../motion";

  let el: HTMLDivElement | undefined = $state();
  let active = $state(-1);
  let pos = $state({ left: 0, top: 0, origin: "top left" });

  const actionable = $derived(
    contextMenu.items.map((it, i) => (it !== "sep" && !it.disabled ? i : -1)).filter((i) => i >= 0),
  );

  async function onContext(e: MouseEvent) {
    e.preventDefault();
    const items = buildMenu(e);
    if (!items.length) return contextMenu.close();
    contextMenu.close();
    await tick();
    active = -1;
    pos = { left: e.clientX, top: e.clientY, origin: "top left" };
    contextMenu.show(e.clientX, e.clientY, items, document.activeElement as HTMLElement | null);
    await tick();
    place();
  }

  // Keep the menu inside the window; grow away from the edge it would hit.
  function place() {
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const flipX = contextMenu.x + w + 8 > innerWidth;
    const flipY = contextMenu.y + h + 8 > innerHeight;
    pos = {
      left: Math.max(8, flipX ? contextMenu.x - w : contextMenu.x),
      top: Math.max(8, flipY ? contextMenu.y - h : contextMenu.y),
      origin: `${flipY ? "bottom" : "top"} ${flipX ? "right" : "left"}`,
    };
    el.focus();
  }

  async function run(i: number) {
    const it = contextMenu.items[i];
    if (!it || it === "sep" || it.disabled) return;
    contextMenu.close();
    contextMenu.target?.focus?.();
    await it.action();
  }

  function key(e: KeyboardEvent) {
    if (!contextMenu.open) return;
    const k = actionable.indexOf(active);
    if (e.key === "Escape") contextMenu.close();
    else if (e.key === "ArrowDown") active = actionable[(k + 1) % actionable.length];
    else if (e.key === "ArrowUp") active = actionable[(k - 1 + actionable.length) % actionable.length];
    else if (e.key === "Home") active = actionable[0];
    else if (e.key === "End") active = actionable[actionable.length - 1];
    else if (e.key === "Enter" || e.key === " ") run(active);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  function outside(e: PointerEvent) {
    if (contextMenu.open && el && !el.contains(e.target as Node)) contextMenu.close();
  }
</script>

<svelte:window
  oncontextmenu={onContext}
  onpointerdown={outside}
  onkeydowncapture={key}
  onblur={() => contextMenu.close()}
  onresize={() => contextMenu.close()}
  onwheel={() => contextMenu.close()}
/>

{#if contextMenu.open}
  <div
    class="cm"
    role="menu"
    tabindex="-1"
    bind:this={el}
    style="left: {pos.left}px; top: {pos.top}px; transform-origin: {pos.origin}"
    in:pop={{ y: 0, from: 0.9, duration: 220 }}
    out:shrink={{ duration: 110 }}
  >
    {#each contextMenu.items as it, i}
      {#if it === "sep"}
        <div class="sep" role="separator"></div>
      {:else}
        <button
          class="item no-press"
          class:danger={it.danger}
          class:active={active === i}
          role="menuitem"
          disabled={it.disabled}
          style="--i: {i}"
          onpointerenter={() => !it.disabled && (active = i)}
          onpointerleave={() => (active = -1)}
          onclick={() => run(i)}
        >
          <span class="ic">{#if it.icon}{@const Icon = it.icon}<Icon size={14} strokeWidth={1.7} />{/if}</span>
          <span class="label">{it.label}</span>
          {#if it.shortcut}<kbd>{it.shortcut}</kbd>{/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  .cm {
    position: fixed;
    z-index: 1000;
    min-width: 210px;
    max-width: 300px;
    padding: 5px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 96%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      inset 0 1px 0 color-mix(in oklab, var(--foreground) 7%, transparent),
      0 14px 36px -8px rgb(0 0 0 / 0.6);
    outline: none;
    font-size: 13px;
    user-select: none;
  }
  .item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 30px;
    padding: 0 10px 0 8px;
    border-radius: var(--r-sm);
    color: var(--foreground);
    text-align: left;
    animation: in 0.26s var(--ease-out) backwards;
    animation-delay: calc(var(--i) * 14ms);
  }
  @keyframes in {
    from {
      opacity: 0;
      transform: translateX(-4px);
    }
  }
  .item.active {
    background: var(--press);
  }
  .item:disabled {
    color: var(--faint);
    cursor: default;
  }
  .ic {
    display: grid;
    place-items: center;
    width: 16px;
    color: var(--text-2);
    transition: transform 0.3s var(--ease-spring), color 0.15s;
  }
  .item.active .ic {
    color: var(--foreground);
    transform: scale(1.12);
  }
  .item:disabled .ic {
    color: var(--faint);
  }
  .label {
    flex: 1;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  kbd {
    font-family: var(--font-ui);
    font-size: 11px;
    color: var(--faint);
  }
  .danger {
    color: color-mix(in oklab, var(--red) 70%, var(--foreground));
  }
  .danger .ic {
    color: var(--red);
  }
  .danger.active {
    background: color-mix(in oklab, var(--red) 14%, transparent);
  }
  .sep {
    height: 1px;
    margin: 5px 6px;
    background: var(--line);
  }
</style>
