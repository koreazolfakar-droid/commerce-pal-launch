#!/usr/bin/env bash
set -euo pipefail
if [[ "$EUID" -ne 0 ]]; then echo "Run with sudo." >&2; exit 1; fi
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
export PATH=/usr/local/bin:/usr/bin:/bin
if ! command -v node >/dev/null || ! node -e 'process.exit([22,24].includes(Number(process.versions.node.split(".")[0]))?0:1)'; then
  echo "Install a supported Node.js 22 or 24 LTS release first (system-wide)." >&2; exit 1
fi
apt-get update
apt-get install -y --no-install-recommends clamav clamav-freshclam ca-certificates
if ! clamscan --help | grep -F -- '--fail-if-cvd-older-than' >/dev/null; then
  echo "Installed ClamAV lacks required freshness check; upgrade from a supported source." >&2; exit 1
fi
if ! id spacecall-scanner >/dev/null 2>&1; then
  useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin spacecall-scanner
fi
install -d -o root -g root -m 0755 /opt/spacecall-scanner
install -d -o root -g root -m 0700 /etc/spacecall-scanner
install -o root -g root -m 0644 "$root/scripts/support-media-scanner.mjs" /opt/spacecall-scanner/support-media-scanner.mjs
install -o root -g root -m 0644 "$root/deploy/oci/spacecall-media-scanner.service" /etc/systemd/system/spacecall-media-scanner.service
if [[ ! -e /etc/spacecall-scanner/scanner.env ]]; then
  install -o root -g root -m 0600 "$root/deploy/oci/scanner.env.example" /etc/spacecall-scanner/scanner.env
fi
systemctl daemon-reload
systemctl enable --now clamav-freshclam.service
echo "Installed. Configure the root-only environment file and verify signatures before enabling the scanner."
echo "No upload activation or automatic scanner start was performed."
