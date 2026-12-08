# Nunchaku

A minimal desktop client for Claude Code. Rust + Tauri 2 shell, Svelte 5 UI.
Runs on Linux, Windows and macOS. Chats run through the `claude` CLI, so they use
whatever account it is signed in to (your Claude subscription).

## Install

Download the latest build from **Releases**:

- **Linux**: `Nunchaku_<version>_amd64.AppImage`. Make it executable
  (`chmod +x Nunchaku_*.AppImage`) and run it. A `.deb` and `.rpm` are there too.
- **Windows**: the `.msi` or `-setup.exe`.
- **macOS** (Apple Silicon): the `.dmg`.

You need [Claude Code](https://claude.com/claude-code) installed and signed in
(`claude auth login`, or *Sign in* inside Nunchaku).

Installed copies check for updates on launch and every few hours; an *Update*
button appears at the bottom of the sidebar (also under Settings → Account).
Updates are signed, and the app installs only builds signed with this project's key.
On Linux, self-update works for the AppImage.

## What it does

- **Live sessions.** Each chat keeps one `claude` process in stream-json mode:
  approve or deny commands and edits as Claude asks, stop without losing the chat,
  queue messages while it works.
- **Checkpoints.** Restore files and/or the conversation to before any message;
  a Changes panel lists every file Claude edited, with diffs.
- **Usage.** A ring in the composer shows this chat's context and your 5-hour
  limit; its card shows the weekly limit, token use and a Compact button.
- **Composer.** `/` commands and skills, `@` project files, `!` shell commands
  (output shared with Claude), pasted or dropped images.
- **Per chat model and effort**, with defaults per project.
- **Project sheet.** CLAUDE.md editor, and sessions you started in a terminal,
  ready to continue here.
- **Git.** Branch and changes in the header, commit / push / pull request, and
  chats in their own worktree.
- **Command palette** (Ctrl K): jump to any chat, search inside every message,
  switch model, effort, permissions or theme, export a chat as Markdown.
- **Notifications** when a long reply lands or Claude needs you while you're elsewhere.
- **Project tools.** MCP servers on/off per folder, and a command to run after
  Claude edits files (formatter, tests), its output shared with Claude.
- **Themes.** Follows the Omarchy theme by default; every colour, the background
  (transparent, solid or an image), the fonts, and rounded or square corners are
  editable and saveable.

## Develop

```sh
mise install          # node + rust, pinned in mise.toml
npm install
npm run tauri dev     # native window
npm run dev           # browser preview with sample data
```

Browser deep links for previews: `#new` (empty chat), `#settings` (settings sheet).

Test the UI against the real CLI in a browser (headless tests use this):

```sh
(cd src-tauri && cargo build --bin nk-dev --features nk-dev)
NK_LIVE=1 npx vite --port 1430   # then open http://localhost:1430/?live
```

## Release

```sh
scripts/release.sh 0.2.0
```

Sets the version, commits, tags `v0.2.0` and pushes. GitHub Actions
(`.github/workflows/release.yml`) builds Linux, Windows and macOS, signs the
update bundles and publishes the release with `latest.json`, which installed
apps read to update themselves.

The signing key lives in `~/.tauri/nunchaku.key` (never commit it) and in the
repository secret `TAURI_SIGNING_PRIVATE_KEY`. Losing it means installed copies
can no longer be updated.

## Shortcuts

| Key        | Action          |
|------------|-----------------|
| Ctrl N     | New chat        |
| Ctrl B     | Toggle sidebar  |
| Ctrl ,     | Settings        |
| F2         | Rename chat     |
| Enter      | Send            |
| Shift Enter| New line        |
| Esc        | Close a panel   |
