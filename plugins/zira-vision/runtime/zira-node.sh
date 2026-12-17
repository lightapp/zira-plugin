#!/bin/sh
# Runs Node.js for Zira on macOS and Linux without asking the user to install it.
# 1. ZIRA_NODE, or a Node.js 20+ already on PATH (never this plugin's own bin/node shim);
# 2. else the runtime Zira keeps in ~/.zira/runtime (ZIRA_HOME/runtime);
# 3. else download the pinned official build from nodejs.org once, check its SHA-256 from
#    node-runtime.json, unpack it there and use it.
#    Claude Code gives a server 30 seconds to start, and after one failure skips it for 15 minutes.
#    So for Zira's MCP server this script answers the handshake itself (first-start.json), and the
#    server takes over when Node.js is there (ZIRA_MCP_STARTED). The download is its own process: it
#    finishes even when this one is stopped.
# Usage: zira-node.sh [--no-download] [--print] SCRIPT [ARGS...]
#   --no-download  use 1 or 2 only; exit 3 when neither exists
#   --print        print the node path instead of running it
#   --fetch        only download (the launcher starts this itself)
set -u
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
root=$(dirname -- "$here")
download=1 print=0 fetch=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-download) download=0; shift ;;
    --print) print=1; shift ;;
    --fetch) fetch=1; shift; break ;;
    *) break ;;
  esac
done

# Releases can lose the executable bit (ZIP, Git tree written as 644); bin/node must keep it.
[ -f "$root/bin/node" ] && [ ! -x "$root/bin/node" ] && chmod +x "$root/bin/node" 2>/dev/null
manifest="$here/node-runtime.json"
version=$(sed -n 's/^ *"version": *"\([0-9.]*\)".*/\1/p' "$manifest" | head -n 1)
minimum=$(sed -n 's/^ *"minimumMajor": *\([0-9]*\).*/\1/p' "$manifest" | head -n 1)
base=$(sed -n 's/^ *"baseUrl": *"\([^"]*\)".*/\1/p' "$manifest" | head -n 1)

run() {
  if [ "$print" = 1 ]; then printf '%s\n' "$1"; exit 0; fi
  node_bin=$1; shift
  exec "$node_bin" "$@"
}

usable() { # a Node.js of at least the minimum major version
  [ -x "$1" ] || return 1
  major=$("$1" -p 'process.versions.node.split(".")[0]' 2>/dev/null) || return 1
  [ -n "$major" ] && [ "$major" -ge "$minimum" ] 2>/dev/null
}

if [ "$fetch" = 0 ]; then
if [ -n "${ZIRA_NODE:-}" ] && usable "$ZIRA_NODE"; then run "$ZIRA_NODE" "$@"; fi
old_ifs=$IFS; IFS=:
for dir in ${PATH:-}; do
  [ -n "$dir" ] || continue
  [ "$dir" = "$root/bin" ] && continue
  if usable "$dir/node"; then IFS=$old_ifs; run "$dir/node" "$@"; fi
done
IFS=$old_ifs
fi

os=$(uname -s) arch=$(uname -m)
# Git Bash on Windows (a skill's `node …`): use the Node.js that zira-node.ps1 keeps for Zira's server;
# only that launcher downloads it.
case "$os" in MINGW*|MSYS*|CYGWIN*)
  win="${ZIRA_HOME:-$HOME/.zira}/runtime/node-v$version-win"
  for exe in "$win-x64/node.exe" "$win-arm64/node.exe"; do usable "$exe" && run "$exe" "$@"; done
  exit 3 ;;
esac
case "$os" in Darwin) os=darwin ;; Linux) os=linux ;; *) echo "Zira: unsupported system $os" >&2; exit 2 ;; esac
case "$arch" in arm64|aarch64) arch=arm64 ;; x86_64|amd64) arch=x64 ;; *) echo "Zira: unsupported processor $arch" >&2; exit 2 ;; esac
# An Intel shell on Apple silicon (Rosetta) still gets the native build.
if [ "$os" = darwin ] && [ "$arch" = x64 ] && [ "$(sysctl -in hw.optional.arm64 2>/dev/null)" = 1 ]; then arch=arm64; fi
platform="$os-$arch"
line=$(grep "\"$platform\"" "$manifest")
file=$(printf '%s' "$line" | sed -n 's/.*"file": *"\([^"]*\)".*/\1/p')
sum=$(printf '%s' "$line" | sed -n 's/.*"sha256": *"\([0-9a-f]*\)".*/\1/p')
[ -n "$file" ] && [ -n "$sum" ] || { echo "Zira: no Node.js build listed for $platform" >&2; exit 2; }

runtime="${ZIRA_HOME:-$HOME/.zira}/runtime"
target="$runtime/node-v$version-$platform"
if [ "$fetch" = 0 ]; then
  if usable "$target/bin/node"; then run "$target/bin/node" "$@"; fi
  [ "$download" = 1 ] || exit 3
  mkdir -p "$runtime" || exit 2
  echo "Zira: getting Node.js $version for $platform (one time, about 50 MB)…" >&2
  log="$runtime/download-error.txt"
  nohup /bin/sh "$here/zira-node.sh" --fetch </dev/null >/dev/null 2>"$log" &
  fetching=$!
  case "${1:-}" in */mcp-server.mjs) if [ "$print" = 0 ]; then
    # Claude Code may ask another question first (server/discover). Then come `initialize` and
    # `tools/list`; the list is empty until the server takes over and announces the real one. Nothing
    # follows before that answer, and `read` takes one line and no more.
    while [ -z "${ZIRA_MCP_STARTED:-}" ]; do
      IFS= read -r line || exit 0
      id=$(printf '%s' "$line" | sed -nE 's/.*"id" *: *([0-9]+|"[^"]*").*/\1/p')
      [ -n "$id" ] || continue
      if printf '%s' "$line" | grep -Eq '"method" *: *"initialize"'; then
        printf '{"jsonrpc":"2.0","id":%s,"result":%s}\n' "$id" "$(cat "$here/first-start.json")"
      elif printf '%s' "$line" | grep -Eq '"method" *: *"tools/list"'; then
        printf '{"jsonrpc":"2.0","id":%s,"result":{"tools":[]}}\n' "$id"
        ZIRA_MCP_STARTED=1; export ZIRA_MCP_STARTED
      else printf '{"jsonrpc":"2.0","id":%s,"error":{"code":-32601,"message":"Method not found"}}\n' "$id"; fi
    done
  fi ;; esac
  wait "$fetching"; status=$?
  cat "$log" >&2; rm -f "$log"
  usable "$target/bin/node" || { [ "$status" = 0 ] && echo "Zira: the downloaded Node.js does not start" >&2; exit 2; }
  run "$target/bin/node" "$@"
fi

lock="$runtime/.lock-$platform"
waited=0
until mkdir "$lock" 2>/dev/null; do
  # Another Zira process is downloading: use its result, or take over when it is gone or stuck.
  usable "$target/bin/node" && exit 0
  owner=$(cat "$lock/pid" 2>/dev/null)
  if { [ -n "$owner" ] && ! kill -0 "$owner" 2>/dev/null; } || [ -n "$(find "$lock" -maxdepth 0 -mmin +10 2>/dev/null)" ]; then rm -rf "$lock"; continue; fi
  [ "$waited" -ge 600 ] && { echo "Zira: still waiting for the Node.js download" >&2; exit 2; }
  sleep 1; waited=$((waited + 1))
done
echo $$ > "$lock/pid"
trap 'rm -rf "$lock" "$runtime/.download-$$" "$runtime/.staging-$$"' EXIT
trap 'exit 2' INT TERM
usable "$target/bin/node" && exit 0
archive="$runtime/.download-$$"
curl -fsSL --retry 2 --proto '=https' --tlsv1.2 -o "$archive" "$base$file" || { echo "Zira: could not download Node.js from nodejs.org" >&2; exit 2; }
if command -v shasum >/dev/null 2>&1; then got=$(shasum -a 256 "$archive" | cut -d' ' -f1); else got=$(sha256sum "$archive" | cut -d' ' -f1); fi
[ "$got" = "$sum" ] || { echo "Zira: the Node.js download did not match its checksum; nothing was installed" >&2; exit 2; }
staging="$runtime/.staging-$$"
mkdir -p "$staging" && tar -xzf "$archive" -C "$staging" || { echo "Zira: could not unpack Node.js" >&2; exit 2; }
rm -rf "$target" && mv "$staging/${file%.tar.gz}" "$target" || exit 2
