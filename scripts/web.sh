#!/usr/bin/env bash
# Fresh, local-only Paseo. The caller's daemon, file associations, and credentials stay untouched.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
npm run typecheck

tmp=$(mktemp -d /tmp/paseo-office-web-XXXXXX)
mkdir -p "$tmp"/{home,samples,profile}
printf '{"pluginsEnabled":true}\n' > "$tmp/home/config.json"
cp samples/*.pdf samples/*.docx samples/*.pptx "$tmp/samples/"
cp samples/paper.pdf "$tmp/samples/reload.pdf"
cp samples/report.docx "$tmp/samples/versions.docx"
port=$(node -e 'const s=require("node:net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
run=(env -u PASEO_AGENT_CWD -u PASEO_AGENT_ID -u PASEO_WORKSPACE_ID
  -u PASEO_HOST HOME="$tmp/profile" PASEO_HOME="$tmp/home"
  PASEO_RELAY_ENABLED=false PASEO_WEB_UI_ENABLED=true PASEO_LISTEN="127.0.0.1:$port"
  paseo --home "$tmp/home")

"${run[@]}" daemon run > "$tmp/daemon.log" 2>&1 &
pid=$!
cleanup() {
  kill -TERM "$pid" 2>/dev/null || true
  wait "$pid" || true
  if [[ "$tmp" == /tmp/paseo-office-web-?????? ]]; then
    rm -rf -- "$tmp"
  fi
}
trap cleanup EXIT
for i in {1..100}; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "Isolated daemon exited early" >&2
    exit 1
  fi
  if grep -q "Listening on 127.0.0.1:$port " "$tmp/daemon.log"; then break; fi
  sleep .15
done
grep -q "Listening on 127.0.0.1:$port " "$tmp/daemon.log"
"${run[@]}" workspace create --path "$tmp/samples" --isolation local --no-background --title 'Viewer samples'
"${run[@]}" plugin install "$PWD"
"${run[@]}" plugin ls
if [[ -n "${PASEO_DESKTOP_BIN:-}" ]]; then
  bash scripts/desktop.sh "$tmp"
else
  node scripts/web.mjs "$tmp"
fi
