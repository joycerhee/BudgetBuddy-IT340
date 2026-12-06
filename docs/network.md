# Network and firewall

BudgetBuddy expects four virtual machines on one VLAN. Only the FrontEnd VM has a path to the public internet. The others stay private. These rules match that layout. Apply them with UFW on each Ubuntu VM, and adjust the private addresses to the ones on your VLAN.

Allow SSH from the machine you administer from before you enable UFW, or you can lock yourself out.

## FrontEnd (public)

Allows web traffic from anywhere and API traffic only toward the BackEnd VM (Nginx opens that connection outbound).

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
```

Nginx on this VM serves `frontend/` and proxies `/api/` to `http://BACKEND_PRIVATE_IP:3000`.

## BackEnd (private)

Accepts the API port only from the FrontEnd VM.

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow from FRONTEND_PRIVATE_IP to any port 3000 proto tcp
sudo ufw enable
```

This VM needs outbound HTTPS so it can reach Resend when a sign-in code is emailed.

## Database (private)

Accepts MongoDB only from the BackEnd VM.

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw allow from BACKEND_PRIVATE_IP to any port 27017 proto tcp
sudo ufw enable
```

Bind MongoDB to the database VM's private address, not `0.0.0.0` on a public interface.

## Logging

The API writes one JSON line per event to stdout. On the BackEnd VM, systemd sends that to the journal (`journalctl -u bb-backend`). The same events for a signed-in person are also stored and shown on Settings. That is the custom log. Passwords, password hashes, email codes, and code hashes are not included.
