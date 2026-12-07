import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";

export default mount(App, { target: document.getElementById("app")! });

// Dev: lets headless tests drive the store.
if (import.meta.env.DEV) {
  Promise.all([import("./lib/chats.svelte"), import("./lib/claude.svelte")]).then(([c, a]) => ((window as any).__nk = { store: c.store, account: a.account }));
}
