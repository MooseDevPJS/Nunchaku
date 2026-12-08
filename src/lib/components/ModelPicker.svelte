<script lang="ts">
  import { store, MODELS, type ModelId } from "../chats.svelte";
  import Picker from "./Picker.svelte";
  import ModelGlyph from "./ModelGlyph.svelte";
  const current = $derived(MODELS.find((m) => m.id === store.model)!);
</script>

{#snippet glyph(id: string)}<ModelGlyph model={id} />{/snippet}

<Picker items={MODELS} value={store.model} label="Claude {current.name}" title="Model" onpick={(id) => (store.model = id as ModelId)} {glyph} />
