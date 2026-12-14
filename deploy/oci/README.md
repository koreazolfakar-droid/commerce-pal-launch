# Oracle Cloud ARM deployment — Space Call media scanner

Use an Always Free-eligible VM.Standard.A1.Flex instance in the OCI home region (2 OCPU, 12 GB RAM, 50 GB default boot disk if within remaining free storage). Choose Ubuntu 24.04 LTS ARM64 or a supported compatible Ubuntu image. Do not select paid resources. No public HTTP service or inbound scanner port is required; restrict SSH to the administrator's IP and use key authentication. Keep OS and ClamAV security updates current.

## Installation
1. Create the instance in OCI and connect over SSH. Install a supported Node.js 22 or 24 LTS from an official distribution, available in /usr/bin or /usr/local/bin. Verify its version and official release integrity.
2. Clone the reviewed repository revision, then run `sudo bash deploy/oci/install.sh`. The installer installs ClamAV and FreshClam, creates a non-login worker account and a hardened systemd unit. It does not start the worker or enable uploads.
3. Use `sudoedit /etc/spacecall-scanner/scanner.env` to set the project URL and the server-only Supabase service-role key from the authorized dashboard. Never commit credentials or paste them into chat. The file must remain root-owned, mode 0600. This legacy service-role credential is broad; use a dedicated restricted scanner credential in a future hardening change.
4. Confirm the freshclam service is running and the official signatures are up to date. Test clean files and the standard harmless EICAR test file locally using the exact scanner settings, checking exit codes 0 and 1 respectively. Do not upload the test file to real customer conversations.
5. Start the worker: `sudo systemctl enable --now spacecall-media-scanner.service`. Check `sudo journalctl -u spacecall-media-scanner.service -n 50 --no-pager`. Verify real successful cycles and the DB heartbeat; do not set readiness based merely on process status.
6. Run isolated acceptance including real clean/rejected image verdicts, auth isolation, stale signatures and scanner outage. Only after verification enable production scanner_ready through an authorized database operation. Test customer-to-staff photo delivery with dedicated test accounts. If anything fails, set scanner_ready=false and stop the worker.

## Operations
No customer payloads or secrets should be logged. The unit runs non-root, with filesystem restrictions and resource limits. Limit network egress to needed HTTPS endpoints where feasible. Monitor CPU/memory, signature age, OCI capacity/reclamation, free-tier usage and heartbeat. Existing Supabase schema is installed but disabled; no new schema or readiness changes are made by this installer. The scanner uses the existing quarantine and explicit publication flow.

References: https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm and https://docs.clamav.net/manual/Usage/SignatureManagement.html
