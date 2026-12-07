<script lang="ts" module>
  export const EFFORTS = [
    { id: "low", name: "Low" },
    { id: "medium", name: "Medium" },
    { id: "high", name: "High" },
    { id: "xhigh", name: "Extra" },
    { id: "max", name: "Max" },
  ] as const;
  export type EffortId = (typeof EFFORTS)[number]["id"];
</script>

<script lang="ts">
  import { onDestroy } from "svelte";
  import { Brain, CircleHelp } from "@lucide/svelte";

  let { value = $bindable<EffortId>("high"), defaultId = "high" as EffortId }: { value?: EffortId; defaultId?: EffortId } = $props();

  const last = EFFORTS.length - 1;
  const index = $derived(Math.max(0, EFFORTS.findIndex((e) => e.id === value)));
  const galaxy = $derived(index === last);
  const pct = $derived((index / last) * 100);
  const defaultIndex = $derived(EFFORTS.findIndex((e) => e.id === defaultId));

  let track: HTMLDivElement;
  let canvas: HTMLCanvasElement | undefined = $state();
  let dragging = $state(false);
  let showHelp = $state(false);

  function setFromX(clientX: number) {
    const r = track.getBoundingClientRect();
    const t = Math.min(1, Math.max(0, (clientX - r.left - 14) / (r.width - 28)));
    value = EFFORTS[Math.round(t * last)].id;
  }
  function down(e: PointerEvent) {
    e.preventDefault(); // no text selection while dragging
    track.focus();
    dragging = true;
    track.setPointerCapture(e.pointerId);
    setFromX(e.clientX);
  }
  function move(e: PointerEvent) {
    if (dragging) setFromX(e.clientX);
  }
  function up() {
    dragging = false;
  }
  function key(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
    if (e.key === "Home") value = EFFORTS[0].id;
    else if (e.key === "End") value = EFFORTS[last].id;
    else if (step) value = EFFORTS[Math.min(last, Math.max(0, index + step))].id;
    else return;
    e.preventDefault();
  }

  // Galaxy: a field of tiny pixels twinkling across the filled track,
  // sparse and dim at the left, dense and bright by the thumb.
  let raf = 0;
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function draw() {
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== w * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const css = getComputedStyle(canvas);
    const colors = [css.getPropertyValue("--g1"), css.getPropertyValue("--g2"), css.getPropertyValue("--g3"), css.getPropertyValue("--g4")].map((c) => c.trim());
    const cell = 4;
    const t = performance.now() / 1000;
    for (let x = 0; x < w; x += cell) {
      const along = x / w; // 0 → 1 toward the thumb
      for (let y = 1; y < h - 1; y += cell) {
        const seed = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const r = seed - Math.floor(seed);
        if (r > 0.25 + along * 0.7) continue; // density grows toward the thumb
        const tw = 0.5 + 0.5 * Math.sin(t * (1.5 + r * 4) + r * 40);
        ctx.globalAlpha = (0.15 + along * 0.85) * (0.35 + 0.65 * tw);
        ctx.fillStyle = colors[Math.floor(r * 97) % colors.length] || "#fff";
        ctx.fillRect(x, y, cell - 1, cell - 1);
      }
    }
    ctx.globalAlpha = 1;
    if (!reduce) raf = requestAnimationFrame(draw);
  }

  $effect(() => {
    if (galaxy && canvas) {
      cancelAnimationFrame(raf);
      draw();
    }
    return () => cancelAnimationFrame(raf);
  });
  onDestroy(() => cancelAnimationFrame(raf));
</script>

<div class="effort" class:galaxy>
  <div class="head">
    <span class="k">Effort</span>
    {#key value}<span class="v">{EFFORTS[index].name}</span>{/key}
    <button class="help" type="button" aria-label="What is effort?" onclick={() => (showHelp = !showHelp)}>
      <CircleHelp size={15} strokeWidth={1.7} />
    </button>
  </div>
  {#if showHelp}
    <p class="tip">How hard Claude thinks before answering. Higher is slower and uses more of your plan.</p>
  {/if}
  <div class="ends"><span>Faster</span><span>Smarter</span></div>

  <div
    class="track"
    class:dragging
    bind:this={track}
    role="slider"
    tabindex="0"
    aria-label="Effort"
    aria-valuemin={0}
    aria-valuemax={last}
    aria-valuenow={index}
    aria-valuetext={EFFORTS[index].name}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onkeydown={key}
    style="--pct: {pct}%"
  >
    <div class="fill"></div>
    {#if galaxy}<canvas class="stars" bind:this={canvas}></canvas>{/if}
    {#each EFFORTS as e, i}
      <span class="stop" class:passed={i < index} class:def={i === defaultIndex} style="left: calc(14px + (100% - 28px) * {i / last})"></span>
    {/each}
    <span class="thumb">
      {#if galaxy}
        <svg class="rays" viewBox="-50 -50 100 100" aria-hidden="true">
          {#each Array(14) as _, i}
            <line x1="0" y1="-19" x2="0" y2={-30 - (i % 3) * 7} transform="rotate({(360 / 14) * i})" style="--d: {i * 0.11}s" />
          {/each}
        </svg>
      {/if}
      <span class="knob"><Brain size={17} strokeWidth={2} /></span>
    </span>
  </div>
  <div class="foot" style="left: calc(14px + (100% - 28px) * {defaultIndex / last})">Default</div>
</div>

<style>
  .effort {
    --pink: color-mix(in oklab, var(--magenta) 45%, var(--red));
    --g1: var(--blue);
    --g2: var(--magenta);
    --g3: var(--pink);
    --g4: color-mix(in oklab, var(--foreground) 50%, white);
    width: 300px;
    padding: 14px 14px 12px;
    position: relative;
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 8px;
    font-size: 14px;
  }
  .k {
    color: var(--text-2);
  }
  .v {
    color: var(--foreground);
    font-weight: 500;
    animation: swap 0.35s var(--ease-out);
  }
  .galaxy .v {
    color: var(--blue);
  }
  @keyframes swap {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
  .help {
    margin-left: auto;
    color: var(--faint);
    display: grid;
    border-radius: 50%;
    transition: color 0.15s, transform 0.2s var(--ease-out);
  }
  .help:hover {
    color: var(--foreground);
    transform: rotate(-12deg);
  }
  .tip {
    margin: 8px 0 0;
    font-size: 12px;
    line-height: 1.45;
    color: var(--text-2);
  }
  .ends {
    display: flex;
    justify-content: space-between;
    margin: 12px 0 8px;
    font-size: 12.5px;
    color: var(--faint);
  }

  .track {
    position: relative;
    height: 28px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--foreground) 6%, transparent);
    cursor: pointer;
    touch-action: none;
    outline: none;
  }
  .track:focus-visible {
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--accent) 60%, transparent);
  }
  .fill {
    position: absolute;
    inset: 0 auto 0 0;
    width: calc(14px + (100% - 28px) * var(--pct) / 100%);
    border-radius: var(--r-sm) 0 0 var(--r-sm);
    background: linear-gradient(90deg, transparent, color-mix(in oklab, var(--magenta) 30%, transparent) 40%, color-mix(in oklab, var(--magenta) 55%, transparent));
    transition: width 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
  }
  .dragging .fill,
  .dragging .thumb {
    transition-duration: 0.18s;
  }
  .galaxy .fill {
    background: linear-gradient(90deg, transparent, color-mix(in oklab, var(--blue) 18%, transparent));
  }
  .stars {
    position: absolute;
    left: 0;
    top: 0;
    width: calc(100% - 14px);
    height: 100%;
    border-radius: var(--r-sm);
    animation: fadein 0.6s ease-out;
    pointer-events: none;
  }
  @keyframes fadein {
    from {
      opacity: 0;
    }
  }
  .stop {
    position: absolute;
    top: 50%;
    width: 3px;
    height: 3px;
    margin: -1.5px 0 0 -1.5px;
    border-radius: 50%;
    background: color-mix(in oklab, var(--foreground) 35%, transparent);
    pointer-events: none;
  }
  .stop.def {
    width: 3px;
    height: 12px;
    margin-top: -6px;
    border-radius: 2px;
  }
  .stop.passed {
    background: color-mix(in oklab, var(--foreground) 55%, transparent);
  }
  .galaxy .stop {
    opacity: 0;
  }

  /* The thumb moves by transform on its own layer: moving it with 'left'
     plus a filter glow left stale copies behind in the transparent window
     (the glow spilled outside the repaint area). Now nothing spills. */
  .thumb {
    position: absolute;
    left: 0;
    top: 50%;
    width: 100%;
    height: 0;
    transform: translate3d(calc(14px + (100% - 28px) * var(--pct) / 100%), 0, 0);
    transition: transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
    will-change: transform;
    pointer-events: none;
  }
  .knob {
    position: absolute;
    left: -16px;
    top: -16px;
    width: 32px;
    height: 32px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: var(--pink);
    background: radial-gradient(circle, color-mix(in oklab, var(--pink) 22%, transparent) 0 40%, transparent 70%);
    transition: color 0.3s, transform 0.2s var(--ease-out);
  }
  .knob :global(svg) {
    fill: color-mix(in oklab, var(--pink) 55%, var(--background));
  }
  .track:active .knob {
    transform: scale(0.9);
  }
  .galaxy .knob {
    color: color-mix(in oklab, var(--blue) 60%, var(--magenta));
    background: radial-gradient(circle, color-mix(in oklab, var(--magenta) 60%, var(--blue)) 0 45%, transparent 70%);
    box-shadow:
      0 0 10px 2px color-mix(in oklab, var(--blue) 55%, transparent),
      0 0 22px 6px color-mix(in oklab, var(--magenta) 35%, transparent);
    animation: pulse 2.4s ease-in-out infinite;
  }
  .galaxy .knob :global(svg) {
    fill: color-mix(in oklab, var(--blue) 35%, color-mix(in oklab, var(--foreground) 50%, white));
    color: color-mix(in oklab, var(--foreground) 50%, white);
  }
  @keyframes pulse {
    50% {
      transform: scale(1.08);
    }
  }
  .rays {
    position: absolute;
    left: -50px;
    top: -50px;
    width: 100px;
    height: 100px;
    overflow: visible;
    animation: spin 18s linear infinite;
  }
  .rays line {
    stroke: color-mix(in oklab, var(--blue) 70%, color-mix(in oklab, var(--foreground) 50%, white));
    stroke-width: 1.2;
    stroke-linecap: round;
    stroke-dasharray: 0.1 3.2;
    animation: ray 1.6s ease-in-out infinite;
    animation-delay: var(--d);
  }
  @keyframes ray {
    0%,
    100% {
      opacity: 0.15;
      stroke-dashoffset: 0;
    }
    50% {
      opacity: 1;
      stroke-dashoffset: -6;
    }
  }
  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
  .foot {
    position: relative;
    display: inline-block;
    transform: translateX(-50%);
    margin-top: 6px;
    font-size: 12px;
    color: var(--faint);
    white-space: nowrap;
  }
</style>
