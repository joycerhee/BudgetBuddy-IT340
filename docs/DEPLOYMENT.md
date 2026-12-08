# Deployment

How BudgetBuddy gets from GitHub onto the three VMs, and how Milestone 3 was deployed on 7 December 2026.

## Where each part runs

| Part | VM | Folder | Started by |
| --- | --- | --- | --- |
| Web pages | FrontEnd (100) | `/var/www/website/frontend` (a clone of this repo at `/var/www/website`) | Nginx, `/etc/nginx/sites-available/website` |
| API | BackEnd (101) | `/opt/budgetbuddy/backend` | systemd, `/etc/systemd/system/bb-backend.service`, as user `bbapi` |
| Database | Database (102) | MongoDB data in `/var/lib/mongodb` | systemd, `mongod` |

The API reads its settings from `/opt/budgetbuddy/backend/.env`: `MONGO_URL` points at `10.10.10.12`, and `RESEND_API_KEY` stays empty (see `docs/network.md`).

## Deploying the front end

The FrontEnd has internet, so it pulls from GitHub directly:

```
cd /var/www/website
git pull
git log --oneline -1
```

Nginx serves the new files right away. In the browser, hard refresh (Ctrl+F5, or Ctrl+Shift+R in Firefox) so it does not show cached pages.

## Deploying the back end

The BackEnd has no internet, so it cannot `git pull`. The FrontEnd hands the files over the private network instead.

1. On the FrontEnd, after `git pull`, share the backend files for a moment:

   ```
   mkdir -p /var/www/website/frontend/_deploy
   cp /var/www/website/backend/*.js /var/www/website/backend/package.json /var/www/website/deploy/get.js /var/www/website/frontend/_deploy/
   cd /var/www/website/backend && ls *.js package.json > /var/www/website/frontend/_deploy/files.txt
   ```

2. On the BackEnd, back up the running version and download the new one:

   ```
   cd /opt/budgetbuddy/backend
   mkdir -p ../backup && cp *.js package.json ../backup/
   node -e "fetch('http://10.10.10.10/_deploy/get.js').then(r=>r.text()).then(eval)"
   ```

   It prints `got` for every file. If `package.json` gained a new dependency, `npm install` also needs internet, so that would have to be planned separately. Milestone 3 uses only `express` and `mongodb`, which were already installed.

3. On the BackEnd, restart and check:

   ```
   systemctl restart bb-backend
   journalctl -u bb-backend -n 5 --no-pager
   ```

   The last line must contain `"event":"server_started"` and `"store":"mongo"`. If it says `"store":"file"`, `MONGO_URL` is missing from `.env` and the app is not using the database VM.

4. On the FrontEnd, remove the shared copy:

   ```
   rm -r /var/www/website/frontend/_deploy
   ```

To roll back, copy the files from `/opt/budgetbuddy/backup/` back into `/opt/budgetbuddy/backend/` and restart the service.

## Milestone 3 deployment, 7 December 2026 (Francesco)

Before: both VMs were still on the Milestone 2 code. The FrontEnd clone was at `f785287` (24 Nov) and the BackEnd had only the single Milestone 2 `server.js`.

1. Checked `/opt/budgetbuddy/backend/.env` on the BackEnd: no `RESEND_API_KEY`, which is correct for a BackEnd with no internet.
2. Confirmed the merged code works with the existing database: same unique index on `users.email` and the same session indexes as Milestone 2, so existing accounts keep working.
3. FrontEnd: `git pull` to `3d9b0e1` (Merge pull request #2, Milestone 3).
4. BackEnd: backed up the Milestone 2 `server.js` as `server.js.m2-backup`, downloaded the 14 backend files from the FrontEnd, restarted `bb-backend`. The journal showed `server_started` with `"store":"mongo"`.
5. Removed `_deploy` from the FrontEnd.
6. Tested on `http://192.168.1.84` with a new account:
   - Register and log in (email step skipped, as expected)
   - Added income, expenses and two debts (a credit card at 25% and a student loan)
   - Dashboard showed the real totals, spending split and recent transactions
   - Tips showed "Your debt level is high" with five tips, the first naming the 25% card (avalanche method)
   - Resources search for "student loan" returned three results
   - Reports showed the six months ending December 2026
   - Settings: turned on the authenticator app; the activity log listed the password hash, sign-in, searches and other events
