# Network and firewall

BudgetBuddy runs on three Debian 13 virtual machines on Evan's Proxmox server (node `pve2`). Only the FrontEnd VM is reachable from outside. The BackEnd and Database VMs sit on a private network with no internet access and no SSH.

## Layout

```
Home network / Tailscale (192.168.1.0/24)
        |
   FrontEnd VM 100   ens18 192.168.1.84   +   ens19 10.10.10.10
        |
   ---- private bridge vmbr1 (10.10.10.0/24, no gateway, no internet) ----
        |                                   |
   BackEnd VM 101   10.10.10.11        Database VM 102   10.10.10.12
```

| VM | Proxmox ID | Address | Runs | Port |
| --- | --- | --- | --- | --- |
| FrontEnd | 100 | 192.168.1.84 and 10.10.10.10 | Nginx: serves `frontend/`, proxies `/api/` | 80 |
| BackEnd | 101 | 10.10.10.11 | Node.js + Express (`bb-backend` service) | 3000 |
| Database | 102 | 10.10.10.12 | MongoDB 8.0 | 27017 |

## The private network (VLAN)

- `vmbr1` is a Linux bridge in Proxmox (pve2 > System > Network) with no IP, no gateway and no physical port, so nothing on it can reach the internet.
- The FrontEnd has two network cards: `ens18` on the home network (`vmbr0`) and `ens19` on `vmbr1`.
- The BackEnd and Database have one network card each, on `vmbr1` only.
- Each private address is set as static in `/etc/network/interfaces` with no `gateway` line. For example, on the BackEnd:

```
auto ens18
iface ens18 inet static
    address 10.10.10.11/24
```

Check it: `ping -c 2 8.8.8.8` on the BackEnd or Database prints `Network is unreachable`.

## Firewall (UFW)

Every VM blocks all incoming traffic by default and allows only what it needs. Logging is on, so blocked attempts appear in the kernel log.

| VM | Rules |
| --- | --- |
| FrontEnd | `ufw allow 80/tcp` (website). `ufw allow 22/tcp` only while the team still manages it over SSH. |
| BackEnd | `ufw allow from 10.10.10.10 to any port 3000 proto tcp`. No SSH. |
| Database | `ufw allow from 10.10.10.11 to any port 27017 proto tcp`. No SSH. |

Base commands on each VM:

```
apt install -y ufw
ufw default deny incoming
ufw default allow outgoing
ufw logging on
ufw enable
ufw status verbose
```

SSH was removed from the BackEnd and Database (`ufw delete allow 22/tcp`). They are managed through the Proxmox console, which does not use the network, so an open SSH port there was only an extra way in.

Check it from the FrontEnd and the Database:

```
# On the FrontEnd: allowed
curl --max-time 5 http://10.10.10.11:3000/api/health      # {"ok":true,...}

# On the Database: blocked by the BackEnd firewall
curl --max-time 5 http://10.10.10.11:3000/api/health      # times out
```

Then on the BackEnd, `journalctl -k --no-pager | grep UFW | tail` shows the `[UFW BLOCK]` line for that attempt.

## MongoDB

`/etc/mongod.conf` on the Database VM:

```
net:
  port: 27017
  bindIp: 127.0.0.1,10.10.10.12

security:
  authorization: enabled
```

The app connects as `bbapp`, which has `readWrite` on the `budgetbuddy` database only. The connection string is in `/opt/budgetbuddy/backend/.env` on the BackEnd (`chmod 640`, owner `root:bbapi`), never in GitHub.

The Database VM's CPU type is set to `host` in Proxmox, because MongoDB 5.0 and newer needs the AVX instruction set.

## Email codes

The BackEnd has no internet, so it cannot reach Resend. On the class network `RESEND_API_KEY` stays empty. Login then skips the email step, and multi-factor authentication is done with an authenticator app (Settings > Authenticator app), which works offline. Do not set the key on the BackEnd: with a key and no internet, every login fails while trying to send mail.

## How the team reaches it

Teammates connect from home through Tailscale. Container CT110 on Proxmox advertises the `192.168.1.0/24` route to the IT340-Project tailnet. Proxmox is at `https://192.168.1.252:8006` and the site at `http://192.168.1.84`.

## Logs

| Log | Where | Command |
| --- | --- | --- |
| Website requests | FrontEnd | `tail -n 20 /var/log/nginx/access.log` |
| API events (system log) | BackEnd | `journalctl -u bb-backend -n 20 --no-pager` |
| Per-user activity (custom log) | MongoDB `logs` collection | Settings page, "Your activity log" |
| Database | Database | `tail -n 20 /var/log/mongodb/mongod.log` |
| Firewall blocks | Any VM | `journalctl -k --no-pager \| grep UFW \| tail` |

Passwords, password hashes, email codes and authenticator secrets are never written to any of these.
