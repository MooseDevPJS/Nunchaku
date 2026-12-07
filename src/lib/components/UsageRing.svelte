<script lang="ts">
  import { FoldVertical, RefreshCw } from "@lucide/svelte";
  import { store, fmtTokens } from "../chats.svelte";
  import { account } from "../claude.svelte";
  import { pop, shrink } from "../motion";

  let { onCompact }: { onCompact: () => void } = $props();

  let open = $state(false);
  let root: HTMLDivElement;
  let loading = $state(false);

  const chat = $derived(store.active);
  const ctx = $derived(chat?.ctx ?? null);
  const u = $derived(account.usage);
  const ctxPct = $derived(ctx ? Math.min(100, ctx.used / ctx.max * 100) : 0);
  const fivePct = $derived(u?.fiveHour != null ? Math.min(100, u.fiveHour * 100) : 0);
  const weekPct = $derived(u?.sevenDay != null ? Math.min(100, u.sevenDay * 100) : 0);

  // Ring geometry: the outer ring is this chat's context, the inner one the
  // 5-hour limit. Circumference drives stroke-dashoffset.
  const R1 = 9.2;
  const R2 = 5.4;
  const C1 = 2 * Math.PI * R1;
  const C2 = 2 * Math.PI * R2;
  const level = (p: number) => (p >= 90 ? "hot" : p >= 75 ? "warm" : "");

  const label = $derived(
    [ctx ? `Context ${Math.round(ctxPct)}%` : null, u?.fiveHour != null ? `5-hour limit ${Math.round(fivePct)}%` : null].filter(Boolean).join(" · ") || "Usage",
  );

  function resets(ts: number | null | undefined) {
    if (!ts) return "";
    const ms = ts * 1000 - Date.now();
    if (ms <= 0) return "resets now";
    const h = Math.floor(ms / 3600_000);
    const m = Math.round((ms % 3600_000) / 60_000);
    if (h < 24) return `resets in ${h ? `${h}h ` : ""}${m}m`;
    return "resets " + new Date(ts * 1000).toLocaleString("en", { weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  }

  async function refresh() {
    loading = true;
    try {
      if (chat) await store.refreshContext(chat);
      await account.probe(store.project?.path ?? null, !chat || !account.usage?.at || Date.now() - account.usage.at > 60_000);
    } finally {
      loading = false;
    }
  }

  function toggle() {
    open = !open;
    if (open) refresh();
  }
  function outside(e: PointerEvent) {
    if (open && !root.contains(e.target as Node)) open = false;
  }

  // Cache re-reads are cheap and repeat every turn, so they're shown apart.
  const total = $derived(chat?.tokens ? chat.tokens.input + chat.tokens.output : 0);
</script>

<svelte:window onpointerdown={outside} onkeydown={(e) => e.key === "Escape" && open && ((open = false), e.stopPropagation())} />

<div class="wrap" bind:this={root}>
  <button type="button" class="ring" class:open onclick={toggle} aria-haspopup="dialog" aria-expanded={open} title={label} aria-label={label}>
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <circle class="track" cx="12" cy="12" r={R1} />
      <circle class="fill outer {level(ctxPct)}" cx="12" cy="12" r={R1} stroke-dasharray={C1} stroke-dashoffset={C1 * (1 - ctxPct / 100)} />
      <circle class="track" cx="12" cy="12" r={R2} />
      <circle class="fill inner {level(fivePct)}" cx="12" cy="12" r={R2} stroke-dasharray={C2} stroke-dashoffset={C2 * (1 - fivePct / 100)} />
    </svg>
  </button>

  {#if open}
    <div class="pop" role="dialog" aria-label="Usage" in:pop={{ y: 8, from: 0.94 }} out:shrink>
      <div class="head">
        <h3>Plan usage</h3>
        <button type="button" class="re" class:loading onclick={refresh} title="Refresh" aria-label="Refresh usage"><RefreshCw size={13} strokeWidth={1.8} /></button>
      </div>
      {#if u && (u.fiveHour != null || u.sevenDay != null)}
        {#each [{ l: "5-hour limit", p: fivePct, r: u.fiveHourResets, k: "inner" }, { l: "Weekly limit", p: weekPct, r: u.sevenDayResets, k: "week" }] as row, i}
          <div class="meter" style="--i: {i}">
            <div class="mrow"><span>{row.l}</span><output>{Math.round(row.p)}%</output></div>
            <div class="bar"><span class={level(row.p)} style="width: {row.p}%"></span></div>
            <div class="sub">{resets(row.r)}</div>
          </div>
        {/each}
      {:else}
        <p class="empty">{loading ? "Reading your limits…" : "Limits aren't available right now."}</p>
      {/if}

      <div class="head second"><h3>This chat</h3></div>
      {#if ctx}
        <div class="meter" style="--i: 2">
          <div class="mrow"><span>Context</span><output>{fmtTokens(ctx.used)} of {fmtTokens(ctx.max)}</output></div>
          <div class="bar stack">
            {#each ctx.cats as c, i}<span style="width: {(c.tokens / ctx.max) * 100}%; --o: {1 - i * 0.16}" title="{c.name}: {fmtTokens(c.tokens)}"></span>{/each}
          </div>
          <div class="sub">{Math.round(ctxPct)}% full{ctxPct >= 75 ? " · compacting soon frees space" : ""}</div>
        </div>
        <ul class="cats">
          {#each ctx.cats as c, i}<li><i style="--o: {1 - i * 0.16}"></i><span>{c.name}</span><output>{fmtTokens(c.tokens)}</output></li>{/each}
        </ul>
      {:else if chat}
        <p class="empty">{loading ? "Reading this chat…" : "Shows up after Claude's next reply."}</p>
      {:else}
        <p class="empty">Start a chat to see how full its context is.</p>
      {/if}
      {#if chat?.tokens}
        <div class="used">
          <div class="mrow"><span>Tokens used</span><output>{fmtTokens(total)}</output></div>
          <div class="sub">{fmtTokens(chat.tokens.input)} in · {fmtTokens(chat.tokens.output)} out · {fmtTokens(chat.tokens.cached)} re-read from cache</div>
        </div>
      {/if}
      <button type="button" class="nk-btn compact" disabled={!chat?.messages.length || store.busy} onclick={() => ((open = false), onCompact())}>
        <FoldVertical size={14} strokeWidth={1.7} /> Compact conversation
      </button>
    </div>
  {/if}
</div>

<style>
  .wrap {
    position: static;
  }
  .ring {
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border-radius: 50%;
  }
  .ring:hover,
  .ring.open {
    background: var(--hover);
  }
  svg {
    transform: rotate(-90deg);
    overflow: visible;
  }
  circle {
    fill: none;
  }
  .track {
    stroke: color-mix(in oklab, var(--foreground) 12%, transparent);
    stroke-width: 2.2;
  }
  .fill {
    stroke-width: 2.2;
    stroke-linecap: round;
    transition:
      stroke-dashoffset 0.9s var(--ease-out),
      stroke 0.4s ease;
  }
  .outer {
    stroke: var(--accent);
  }
  .inner {
    stroke: color-mix(in oklab, var(--foreground) 70%, transparent);
  }
  .fill.warm {
    stroke: var(--yellow);
  }
  .fill.hot {
    stroke: var(--red);
  }

  .pop {
    position: absolute;
    right: 0;
    bottom: calc(100% + 10px);
    z-index: 25;
    width: 320px;
    padding: 14px 16px 16px;
    border-radius: var(--r-md);
    background: color-mix(in oklab, var(--surface) 97%, var(--foreground) 3%);
    box-shadow:
      inset 0 0 0 1px var(--line-strong),
      0 16px 40px -10px rgb(0 0 0 / 0.6);
    transform-origin: bottom right;
    cursor: default;
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
  }
  .head.second {
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid var(--line);
  }
  h3 {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
  }
  .re {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    color: var(--faint);
  }
  .re:hover {
    color: var(--foreground);
    background: var(--hover);
  }
  .re.loading :global(svg) {
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .meter {
    margin-top: 10px;
    animation: row-in 0.4s var(--ease-out) backwards;
    animation-delay: calc(var(--i) * 50ms);
  }
  @keyframes row-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
  .mrow {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 12.5px;
  }
  output {
    font-variant-numeric: tabular-nums;
    color: var(--text-2);
  }
  .sub {
    margin-top: 5px;
    font-size: 11.5px;
    color: var(--faint);
  }
  .bar {
    display: flex;
    height: 6px;
    margin-top: 6px;
    border-radius: 999px;
    overflow: hidden;
    background: color-mix(in oklab, var(--foreground) 9%, transparent);
  }
  .bar span {
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
    transform-origin: left;
    animation: grow 0.8s var(--ease-out) backwards;
  }
  .bar span.warm {
    background: var(--yellow);
  }
  .bar span.hot {
    background: var(--red);
  }
  .bar.stack span {
    border-radius: 0;
    background: color-mix(in oklab, var(--accent) calc(var(--o) * 100%), transparent);
  }
  .bar.stack span + span {
    box-shadow: inset 1px 0 0 color-mix(in oklab, var(--surface) 80%, transparent);
  }
  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
  .cats {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px 14px;
    margin: 10px 0 0;
    padding: 0;
    list-style: none;
    font-size: 11.5px;
    color: var(--text-2);
  }
  .cats li {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .cats span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .cats i {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 2px;
    background: color-mix(in oklab, var(--accent) calc(var(--o) * 100%), transparent);
  }
  .used {
    margin-top: 14px;
  }
  .empty {
    margin: 6px 0 0;
    font-size: 12px;
    color: var(--faint);
  }
  .compact {
    width: 100%;
    justify-content: center;
    margin-top: 16px;
  }
</style>
