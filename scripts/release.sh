#!/usr/bin/env bash
# Usage: scripts/release.sh 0.2.0
# Sets the version everywhere, commits, tags v<version> and pushes.
# GitHub Actions then builds and publishes the release; installed apps update.
set -euo pipefail
cd "$(dirname "$0")/.."
v="${1:?version, e.g. 0.2.0}"
[[ "$v" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Version must look like 1.2.3"; exit 1; }
[ -z "$(git status --porcelain)" ] || { echo "Commit or stash your changes first."; exit 1; }
npm version "$v" --no-git-tag-version >/dev/null
sed -i "0,/\"version\": \"[^\"]*\"/s//\"version\": \"$v\"/" src-tauri/tauri.conf.json
sed -i "0,/^version = \"[^\"]*\"/s//version = \"$v\"/" src-tauri/Cargo.toml
(cd src-tauri && cargo update -p nunchaku --offline >/dev/null 2>&1 || true)
git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "Release v$v"
git tag "v$v"
git push origin HEAD "v$v"
echo "Pushed v$v. Follow the build: gh run watch"
