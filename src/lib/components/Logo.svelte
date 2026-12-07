<script lang="ts">
  import { onMount } from "svelte";
  import { createLogo, cssColor } from "../logo/nunchaku-gl";
  import { appearance } from "../appearance.svelte";

  /** hero: the big animated mark; mark: the small one in the sidebar. */
  let { variant = "hero", label = "Nunchaku" }: { variant?: "hero" | "mark"; label?: string } = $props();

  let canvas: HTMLCanvasElement;
  let logo: ReturnType<typeof createLogo> | null = null;

  function palette() {
    const css = getComputedStyle(document.documentElement);
    const v = (n: string) => cssColor(css.getPropertyValue(n).trim() || "#fff");
    return { ink: v("--foreground"), lacquer: v("--foreground"), gold: v("--yellow"), wrap: v("--accent"), bg: v("--background") };
  }

  onMount(() => {
    logo =
      variant === "hero"
        ? createLogo(canvas, { pixel: 1.5, transparent: true, interactive: true, whirl: true, fill: 1.18, palette: palette() })
        : createLogo(canvas, { pixel: 1, transparent: true, interactive: false, whirl: false, instant: true, fill: 1.05, palette: palette() });
    return () => logo?.destroy();
  });

  // Follow theme changes.
  $effect(() => {
    appearance.palette();
    queueMicrotask(() => logo?.setPalette(palette()));
  });
</script>

<div class="wrap {variant}" role="img" aria-label={label}><canvas bind:this={canvas}></canvas></div>

<style>
  canvas {
    display: block;
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
  }
  .hero {
    width: 420px;
    height: 380px;
  }
  .mark {
    width: 30px;
    height: 30px;
  }
</style>
