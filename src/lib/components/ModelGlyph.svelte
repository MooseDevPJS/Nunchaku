<script lang="ts">
  // One mark per model, drawn from its name so they read apart at a glance:
  //   Haiku  — three lines, short-long-short, the 5-7-5 of a haiku (green: light, quick)
  //   Sonnet — a four-line stanza ending on an indented turn (accent: the everyday one)
  //   Opus   — a crown for the magnum opus (gold: the most capable)
  let { model, size = 16 }: { model: string; size?: number } = $props();
</script>

<svg class="glyph {model}" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if model === "haiku"}
    <path d="M5 4.5h6M2.5 8h11M5 11.5h6" />
  {:else if model === "sonnet"}
    <path d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M6.5 12.5h7" />
  {:else}
    <path d="M2.5 11.5 2 4.8l3.4 2.9L8 3l2.6 4.7L14 4.8l-.5 6.7z" />
    <path d="M3 13.6h10" />
  {/if}
</svg>

<style>
  .glyph {
    flex: none;
    display: block;
  }
  .haiku {
    color: var(--green);
  }
  .sonnet {
    color: var(--accent);
  }
  .opus {
    color: var(--yellow);
  }
</style>
