# Donut Manager 4.2 — Service Recovery

Consolidates version 4.1 and the Service Recovery hotfix. See INSTALL_4.2.txt for fresh installation and in-place upgrade. Existing data and credentials are not included in this release.

- Java and Bedrock: retry recognized temporary network/server connection errors, including exact End of stream and ReadTimeoutException messages when allowed by disconnect metadata. Unknown local client errors after established connection may retry. Explicit access restrictions, authentication failures, manual stops and unrecognized server kicks are not retried. Retry limits and global auto-reconnect still apply.
- Temporarily unavailable approved routes: wait without consuming retry budget, resume only after route validation. No change to VPN service failure policy or access restrictions.
- Retains 4.1 farm metadata filtering, worker home recovery and experimental stationary input and sneak for Bedrock 1.26.60. No complete physics engine. Stationary input disabled by default.
- Fresh VPS setup: install.sh (normal sudo-enabled user). In-place upgrade: scripts/upgrade-vps.sh, from a separate clone, only 4.1 or 4.2. Does not copy data/, runtime, credentials or service configuration. Brief disconnect during upgrade; restart bots manually.
- Termux LAN mode is retained for private IPv4 servers you administer. Use only on servers where automation and network configuration are permitted.

See TESTING.md for limitations. Live farm, VPN-provider uptime and server-side disconnections are not guaranteed resolved.
