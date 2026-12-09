# 4.2 verification

Built by merging the exact seven source/test files from the 4.1 Service Recovery hotfix into the original 4.1 release and updating the release metadata and installer.
Local Node v22.16.0: three successive `node --test` runs, 148 passed each, zero failures (444 executions). JavaScript syntax checks and Bash syntax checks passed. Tests use simulated network/client and service behavior, not a live game server. No dependencies were downloaded for this packaging run.

Not verified for this release: real Bedrock serializer (requires installed Node 24+ and Bedrock dependencies), live server sessions, full physics, provider-side VPN uptime, actual systemd service restart on a VPS, or fresh dependency installation. The existing upgrade script checks real Bedrock encoders on the VPS before copying code and verifies manager/previously active worker process IDs after restart. The installer does not intentionally replace any account data, credentials, certificates or VPN configurations. Unknown or explicit policy kicks remain terminal. Stationary input and sneak are experimental.
