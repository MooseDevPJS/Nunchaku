<script lang="ts">
  import { store, MODELS, type ModelId } from "../chats.svelte";
  import Picker from "./Picker.svelte";
  const current = $derived(MODELS.find((m) => m.id === store.model)!);
</script>

<Picker items={MODELS} value={store.model} label="Claude {current.name}" title="Model" onpick={(id) => (store.model = id as ModelId)} />
