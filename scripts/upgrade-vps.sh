#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
SOURCE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
DEST="$HOME/donut-manager"
[[ $(id -u) != 0 && "$SOURCE" != "$DEST" && -x "$DEST/.runtime/node/bin/node" ]] || { echo 'Use a separate 4.2 extraction, as the normal Ubuntu user.' >&2; exit 1; }
export PATH="$DEST/.runtime/node/bin:$PATH"
node - "$DEST/package.json" "$SOURCE/package.json" <<'JS'
const a=require('node:assert/strict'),old=require(process.argv[2]),next=require(process.argv[3]);a.ok(['4.1.0','4.2.0'].includes(old.version),'Requires installed 4.1 or 4.2');a.equal(next.version,'4.2.0');for(const k of ['dependencies','overrides','engines'])a.deepEqual(old[k],next[k],k+' differs');
JS
[[ $# -eq 0 || ( $# -eq 1 && $1 == --check-only ) ]] || exit 2
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
cp -a "$SOURCE/"{src,public,scripts,tests,package.json} "$WORK/"
(cd "$WORK" && node --test)
ln -s "$DEST/.runtime" "$WORK/.runtime"
(cd "$WORK" && node scripts/check-bedrock.js)
if [[ ${1:-} == --check-only ]]; then echo 'Checks passed. No live files or services changed.'; exit 0; fi
systemctl is-active --quiet donut-manager.service || { echo 'Dashboard service not active; no changes made.'; exit 1; }
# Probe the exact permitted operations without requiring sudo -v. No password bypass.
sudo -n -l systemctl restart donut-manager.service >/dev/null
slots=(); pids=()
for i in {1..5}; do
 unit="dmvpn-worker@$i.service"
 if systemctl is-active --quiet "$unit"; then
  [[ " $(systemctl show -p PartOf --value "$unit") " == *" donut-manager.service "* ]] || { echo "$unit not linked to manager; no changes made." >&2; exit 1; }
  slots+=("$unit"); pids+=("$(systemctl show -p MainPID --value "$unit")")
 fi
done
oldpid=$(systemctl show -p MainPID --value donut-manager.service)
BACKUP=$(mktemp -d "$HOME/donut-v42-backup-XXXXXX")
files=(package.json src/manager.js src/reliability.js src/vpn-worker.js src/server.js public/app.js public/index.html tests/bedrock.test.js tests/isolated-vpn.test.js tests/reliability.test.js scripts/upgrade-vps.sh scripts/systemd-install.sh README.md TESTING.md INSTALL_4.2.txt)
for f in "${files[@]}"; do
 [[ -f "$SOURCE/$f" && ! -L "$SOURCE/$f" ]] || { echo "Missing source: $f"; exit 1; }
 if [[ -e "$DEST/$f" ]]; then [[ -f "$DEST/$f" && ! -L "$DEST/$f" ]] || exit 1; mkdir -p "$BACKUP/$(dirname "$f")"; cp -a "$DEST/$f" "$BACKUP/$f"; fi
done
if [[ -f "$DEST/.runtime/deps.sha256" ]]; then cp -a "$DEST/.runtime/deps.sha256" "$BACKUP/deps.sha256"; fi
oldhash=$(sha256sum "$DEST/package.json" | awk '{print $1}')
rollback(){
 rc=$?; trap - ERR; set +e
 for f in "${files[@]}"; do if [[ -f "$BACKUP/$f" ]]; then cp -a "$BACKUP/$f" "$DEST/$f"; else rm -f "$DEST/$f"; fi; done
 if [[ -f "$BACKUP/deps.sha256" ]]; then cp -a "$BACKUP/deps.sha256" "$DEST/.runtime/deps.sha256"; fi
 sudo -n systemctl restart donut-manager.service
 echo "Upgrade failed; restored source from $BACKUP. Check service status." >&2; exit "$rc"
}
trap rollback ERR
for f in "${files[@]}"; do cp -a "$SOURCE/$f" "$DEST/$f"; done
if [[ -f "$BACKUP/deps.sha256" && $(cat "$BACKUP/deps.sha256") == "$oldhash" ]]; then sha256sum "$DEST/package.json" | awk '{print $1}' > "$DEST/.runtime/deps.sha256"; fi
sudo -n systemctl restart donut-manager.service
verify(){
 systemctl is-active --quiet "$1" || return 1
 local pid; pid=$(systemctl show -p MainPID --value "$1")
 [[ "$pid" =~ ^[1-9][0-9]*$ && "$pid" != "$2" ]]
}
ready=0
for i in {1..15}; do
 if verify donut-manager.service "$oldpid"; then
  ready=1
  for k in "${!slots[@]}"; do if ! verify "${slots[k]}" "${pids[k]}"; then ready=0; break; fi; done
  if ((ready)); then break; fi
 fi
 sleep 2
done
((ready))
trap - ERR
printf '4.2 installed. Verified fresh manager and previously active worker processes. Source backup: %s\nSaved accounts, password, auth and VPN settings retained. Start bots manually.\n' "$BACKUP"
