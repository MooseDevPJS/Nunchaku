<script lang="ts">
  import { FolderPlus, LogIn, RefreshCw } from "@lucide/svelte";
  import { store } from "../chats.svelte";
  import { account, pickFolder } from "../claude.svelte";
  import Logo from "./Logo.svelte";

  async function addProject() {
    const p = await pickFolder();
    if (p) store.addProject(p);
  }

  const s = $derived(account.status);
  const state = $derived(
    !s ? "loading" : !s.installed ? "install" : !s.loggedIn ? "login" : store.projects.length === 0 ? "project" : "ready",
  );
</script>

<section class="empty">
  <div class="hero"><Logo variant="hero" /></div>

  {#key state}
  <div class="copy">
  {#if state === "install"}
    <h1>Claude Code isn't installed</h1>
    <p>Nunchaku runs on the Claude Code CLI. Install it, then check again.</p>
    <code class="cmd">curl -fsSL https://claude.ai/install.sh | bash</code>
    <button class="primary ia-spin" onclick={() => account.refresh()}>
      <RefreshCw size={15} strokeWidth={1.8} /> Check again
    </button>
  {:else if state === "login"}
    <h1>Connect your Claude account</h1>
    {#if account.waitingForLogin}
      <p>Finish signing in in the terminal and your browser. This page updates on its own.</p>
      <button class="primary" disabled><span class="dot"></span> Waiting for sign-in…</button>
    {:else}
      <p>Sign in with your Claude subscription. Chats run on your plan's usage.</p>
      <button class="primary ia-right" onclick={() => account.login()}>
        <LogIn size={15} strokeWidth={1.8} /> Sign in with Claude
      </button>
    {/if}
  {:else if state === "project"}
    <h1>Pick a project to work on</h1>
    <p>Claude reads and edits files inside the folder you choose.</p>
    <button class="primary ia-open" onclick={addProject}>
      <FolderPlus size={15} strokeWidth={1.8} /> Add project folder
    </button>
  {:else}
    <h1>What should we build?</h1>
    {#if store.project}<p>in <code>{store.project.path}</code></p>{/if}
  {/if}
  </div>
  {/key}
</section>

<style>
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
  }

  /* The canvas is larger than the space it takes, so the whirl has room
     to swing past the heading without being clipped. */
  .hero {
    margin: -170px 0 4px;
    pointer-events: none;
  }
  .copy {
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .copy > :global(*) {
    animation: up 0.55s var(--ease-out) backwards;
  }
  .copy > :global(:nth-child(1)) {
    animation-delay: 0.08s;
  }
  .copy > :global(:nth-child(2)) {
    animation-delay: 0.16s;
  }
  .copy > :global(:nth-child(3)) {
    animation-delay: 0.24s;
  }
  .copy > :global(:nth-child(4)) {
    animation-delay: 0.32s;
  }
  @keyframes up {
    from {
      opacity: 0;
      transform: translateY(10px);
    }
  }

  h1 {
    margin: 0;
    font-size: 26px;
    font-weight: 500;
    letter-spacing: -0.02em;
    line-height: 1.2;
    text-wrap: balance;
  }

  p {
    margin: 10px 0 0;
    max-width: 46ch;
    color: var(--faint);
    font-size: 13px;
    line-height: 1.5;
    text-wrap: pretty;
  }
  p code {
    font-size: 12px;
    color: var(--text-2);
  }

  .cmd {
    margin-top: 16px;
    padding: 8px 12px;
    border-radius: var(--r-sm);
    background: color-mix(in oklab, var(--background) 45%, transparent);
    box-shadow: inset 0 0 0 1px var(--line);
    font-size: 12px;
    color: var(--text-2);
    user-select: all;
  }

  .primary:active:not(:disabled) {
    transform: scale(0.95);
  }
  .primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 36px;
    margin-top: 20px;
    padding: 0 16px;
    border-radius: 999px;
    color: var(--background);
    background: var(--accent);
    font-weight: 500;
    box-shadow: 0 6px 18px -6px color-mix(in oklab, var(--accent) 60%, transparent);
    transition: transform 0.15s var(--ease-out), opacity 0.15s;
  }
  .primary:hover:not(:disabled) {
    transform: translateY(-1px);
  }
  .primary:disabled {
    cursor: default;
    color: var(--text-2);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
    animation: breathe 1.2s ease-in-out infinite;
  }
  @keyframes breathe {
    50% {
      opacity: 0.3;
      transform: scale(0.75);
    }
  }
</style>
