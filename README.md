# BudgetBuddy

BudgetBuddy is a personal budget site for IT 340. You create an account, sign in with your password and a code from your authenticator app, then record income, expenses, debts, monthly budgets, and savings goals. The dashboard, search, six-month report and debt tips all use those records.

The pages stay the HTML and CSS from the course repository. Express and Node serve them and the API. MongoDB is the database when `MONGO_URL` is set. Without it, the API keeps the same records in `data/store.json` so the site can run before the database VM is up.

## Run it locally

```bash
npm install
npm start
```

Open the site at `http://127.0.0.1:3000`. To use another port:

```bash
PORT=4317 HOST=127.0.0.1 npm start
```

Tests:

```bash
npm test
```

The backend folder also has its own `package.json` for the BackEnd VM, where the process is started with `node server.js` from `/opt/budgetbuddy/backend`.

## Sign-in

1. Register with your name, email, and a password of 8 to 128 characters.
2. Log in. If you turned on the authenticator app in Settings, enter the 6-digit code from Google Authenticator, Microsoft Authenticator or a similar app.
3. Where email is configured, accounts without the authenticator app get a 6-digit code by email through [Resend](https://resend.com) instead. It expires in 10 minutes.

On the class VMs the BackEnd has no internet, so email codes are off and the authenticator app is the second step. See `docs/network.md`.

Passwords are hashed with Node's built-in scrypt before they are stored. Email codes are stored as SHA-256 hashes. Neither the password nor the code is written to the log. The Settings page shows your activity, including those hash events.

If `RESEND_API_KEY` is missing, sign-in still completes and the dashboard says the email step was skipped. Set the key to require the code.

`RESEND_FROM` must be an address on a domain you verified in Resend. The default `onboarding@resend.dev` only delivers to the inbox that owns the Resend account.

Forgot password, on the login page, emails a code and then lets you choose a new password.

## What you can do after sign-in

- **Dashboard** shows this month's income, expenses, balance, spending split, recent transactions, and budget progress.
- **Transactions** add, edit, delete, and search records. Search accepts text, type, category, and a date range.
- **Budgets** set a monthly limit per spending category and compare it with what you have spent.
- **Goals** track a savings target and add money toward it.
- **Debts** track credit cards, loans and other debts with balance, interest rate and minimum payment.
- **Tips** measure your debt against your income and, when it is high, give tips based on your own debts and spending.
- **Resources** search ways to save money and options for loans and paying down debt.
- **Reports** show income and expenses for six months.
- **Settings** changes your name, turns the authenticator app on or off, and lists your activity log.

Each person only sees their own records.

## Class network

Keep the three-VM layout from Milestone 2:

- FrontEnd VM: public. Nginx serves `frontend/` and proxies `/api/` to the BackEnd VM.
- BackEnd VM: private. `backend/bb-backend.service` runs this API.
- Database VM: private. MongoDB listens on 27017.

Copy `backend/.env.example` to `backend/.env` on the BackEnd VM. The network, firewall and MongoDB settings are in `docs/network.md`, and how to deploy is in `docs/DEPLOYMENT.md`.

## What changed

`docs/WHAT_CHANGED.md` is the review note: the original course repo, every file that was added or edited, and how sign-in, search, budgets, goals, storage, and logs work.

## AI assistance

See `docs/AI_USAGE.md`.
