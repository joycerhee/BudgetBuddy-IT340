# What changed in BudgetBuddy

This note is for review. It describes the original course repository, what was added for a working site, and how each new piece behaves. All of it is merged into `main` (pull request #2) and deployed on the class VMs (see `docs/DEPLOYMENT.md`).

The starting point was the public repo at https://github.com/joycerhee/BudgetBuddy-IT340 (commit history through 24 Nov 2026). That repo already had Milestone 1 pages and a Milestone 2 API.

## What was already there

- `frontend/index.html`, `login.html`, `register.html`, and `style.css`. The dashboard showed sample numbers, not saved records.
- `backend/server.js`, one Express file. It could register, log in, log out, and read the current user.
- Passwords were hashed with Node's built-in scrypt. Email and name were checked as plain strings so a JSON object could not be sent as a MongoDB operator.
- Sessions were random tokens. Only a SHA-256 hash of the token was stored. The cookie was `HttpOnly`.
- Logs were one JSON line per event on stdout, which systemd sends to the journal on the BackEnd VM.
- `backend/bb-backend.service` and `backend/.env.example` described the class VMs: Nginx on the front end, this API on the back end, MongoDB on the database VM.

That behavior is still the base. The single `server.js` file was split so the new routes could sit beside it. `server.js` now only connects storage and starts listening.

## Files added

| File | Role |
| --- | --- |
| `backend/app.js` | Express app: accounts, email codes, sessions, activity, static pages |
| `backend/security.js` | Validation, scrypt passwords, code hashes, cross-site check, rate limits |
| `backend/mail.js` | Sends one email through the Resend HTTP API |
| `backend/store.js` | MongoDB when `MONGO_URL` is set, otherwise a JSON file |
| `backend/ledger.js` | Transactions, search, budgets, goals, summary, reports |
| `backend/test/auth.test.js` | Register, email code, logout, bad password, cross-site block, password reset |
| `backend/test/ledger.test.js` | Search stays on one account, budgets, goals |
| `frontend/app.js` | Shared browser helpers: API calls, money format, sign-in gate |
| `frontend/forgot.html` | Request a reset code and set a new password |
| `frontend/transactions.html` | Add, edit, delete, and search transactions |
| `frontend/budgets.html` | Monthly limits compared with spending |
| `frontend/goals.html` | Savings goals |
| `frontend/reports.html` | Six-month income and expenses |
| `frontend/settings.html` | Name change and the activity log |
| `backend/debts.js` | Debts: add, edit, delete, list |
| `backend/tips.js` | The debt-level algorithm and the tips it picks |
| `backend/advice.js` | `/api/tips` and `/api/resources/search` |
| `backend/resources-data.js` | Curated cost-saving measures and loan options |
| `backend/totp.js` | Authenticator-app codes (RFC 6238, Node `crypto` only) |
| `backend/twofactor.js` | Turning the authenticator app on and off, checking its codes |
| `backend/export.js` | CSV download of transactions |
| `backend/test/features.test.js` | Debts, tips, resources, authenticator app, CSV export |
| `frontend/debts.html` | Debts page |
| `frontend/tips.html` | Tips page |
| `frontend/resources.html` | Resource search page |
| `docs/network.md` | The three VMs, the private network, UFW rules and MongoDB settings |
| `docs/DEPLOYMENT.md` | How the code gets onto the VMs, and the Milestone 3 deployment record |
| `docs/AI_USAGE.md` | What each AI assistant generated |
| `deploy/get.js` | Copies the backend files onto the BackEnd VM, which has no internet |
| `package.json` | Starts the API from the repo root |

## Files changed

- `frontend/login.html` now has a second step for the 6-digit code, a remember-me flag that is actually sent, and a link to `forgot.html`.
- `frontend/index.html` no longer shows the sample $3,500 / $2,180 figures. It loads `/api/summary` for the signed-in person. The sidebar links go to the new pages.
- `frontend/style.css` gained styles for forms, empty states, errors, and the report rows. The original colors and layout are unchanged.
- `backend/.env.example` lists `RESEND_API_KEY`, `RESEND_FROM`, and `COOKIE_SECURE`.
- `README.md` explains how to run the full site.

`frontend/register.html` still posts the same name, email, and password. The only server change around registration is that the hash event is also stored in the activity log.

## How sign-in works

1. The register form sends `POST /api/register` with JSON. The server checks that the name, email, and password are ordinary strings. The password must be 8 to 128 characters. scrypt produces `scrypt$<salt>$<hash>`. The hash is what gets stored. The log line says `password_hashed` and the algorithm name. It does not include the password or the hash.
2. The login form sends `POST /api/login` with email, password, and whether "Remember me" was checked. Unknown emails and wrong passwords both run one scrypt check, so the timing is similar, and both return "Incorrect email or password."
3. When the password is correct and Resend is configured, the server makes a 6-digit code, stores only `SHA-256(challenge id + code)`, and emails the code. The response is `{ mfaRequired: true, challengeId }`. No session cookie is set yet.
4. The login page then shows the code box. `POST /api/mfa/verify` compares the code with `crypto.timingSafeEqual`. Five wrong tries, or 10 minutes, burns the code. A match deletes the challenge, creates a session, and sets the cookie.
5. "Resend code" calls `POST /api/mfa/resend`. It replaces the hash. The old code stops working.
6. Remember me keeps the cookie for 14 days. Otherwise it lasts 1 hour. Logout deletes that session.

If `RESEND_API_KEY` is empty, `backend/mail.js` reports that mail was skipped. Login still creates a session and the dashboard shows a notice that the email step was skipped.

On the class network the key stays empty on purpose. The BackEnd VM has no internet, so it cannot reach Resend, and with a key set every login would fail while trying to send the email. Multi-factor authentication on the class VMs is the authenticator app instead:

1. In Settings, "Authenticator app" makes a secret (`POST /api/mfa/app/setup`). It stays pending until a code from the app proves the app has it (`POST /api/mfa/app/enable`).
2. After that, a correct password answers `{ mfaRequired: true, method: 'app' }` and no session is created yet.
3. The login page asks for the 6-digit code. `POST /api/mfa/verify` checks it against the current 30-second window and one window either side. The window that matched is saved as `lastStep`, so the same code cannot be used twice.
4. Turning it off (`POST /api/mfa/app/disable`) needs the password and a current code. The secret is never logged or sent back after setup.

Password reset uses the same code machinery with purpose `reset`:

- `POST /api/password/forgot` always answers the same way, whether or not the email exists, so the form does not reveal who has an account.
- `POST /api/password/reset` checks the code, hashes the new password with scrypt, and replaces the stored hash.

A state-changing request is refused unless `Sec-Fetch-Site` is `same-origin` or `none`. If that header is missing, `Origin` must be present and must not be the string `null`. That blocks another website from submitting the form with the visitor's cookie. Login and register are also limited to 10 tries per IP per minute. Email sends are limited to 5 per address per hour.

## How the budget records work

Every ledger route requires the session cookie. The query always includes that user's id. A second account cannot read or delete the first account's rows. Tests in `backend/test/ledger.test.js` cover that.

Amounts are stored as integer cents. The browser sends dollars (`12.50`). The server rounds to cents (`1250`) and rejects zero, negatives, and amounts over $1,000,000. Dates must be `YYYY-MM-DD`. Categories must be one of the fixed lists:

- Expenses: Housing, Food, Transport, Entertainment, Utilities, Health, Shopping, Other
- Income: Salary, Refund, Gift, Other

An account can hold 2,000 transactions and 20 goals. Writes are limited to 40 per user per minute.

| Action | Request |
| --- | --- |
| List or search | `GET /api/transactions?q=&type=&category=&from=&to=` |
| Add | `POST /api/transactions` |
| Edit | `PATCH /api/transactions/:id` |
| Delete | `DELETE /api/transactions/:id` |
| Month totals | `GET /api/summary?month=YYYY-MM` |
| Six months | `GET /api/reports?month=YYYY-MM` |
| List budgets | `GET /api/budgets?month=YYYY-MM` |
| Save a limit | `PUT /api/budgets` with month, category, and amount |
| Remove a limit | `DELETE /api/budgets/:id` |
| List goals | `GET /api/goals` |
| Add a goal | `POST /api/goals` |
| Add savings or edit | `PATCH /api/goals/:id` with `add`, `saved`, `name`, or `target` |
| Delete a goal | `DELETE /api/goals/:id` |
| Change name | `PATCH /api/me` |
| Activity | `GET /api/activity` |

Search compares the description on the server. The text is escaped before it is used as a MongoDB regular expression, so a search for `.*` does not match everything. Results are capped at 200 rows. Each search writes a `transactions_searched` log line. The activity page shows that a search happened. It does not show the search text.

The summary adds income and expenses for the requested month, compares them with the previous month, groups expenses by category for the donut, and attaches each budget to the amount spent in that category. The report does the same totals for the six months ending at the chosen month.

The dashboard, transactions, budgets, goals, reports, and settings pages call these routes through `frontend/app.js`. Text from the server is placed with `textContent`, not `innerHTML`. If `/api/me` is not logged in, those pages send the browser back to `login.html`.

## Milestone 3 deliverables

The three deliverables signed off for Milestone 3, and where each one is.

### 1. Finance dashboard for income, expenses, reports and debt

- Dashboard: `GET /api/summary` for this month's income, expenses, balance, spending split and recent transactions.
- Reports: `GET /api/reports` for six months of income and expenses.
- Debts page: `GET/POST/PATCH/DELETE /api/debts`. Each debt has a name, a type (credit card, student loan, car loan, personal loan, medical, other), a balance, an APR and a minimum payment. Money is stored in cents and the APR in hundredths of a percent, so nothing is a floating-point number. An account can hold 50 debts.

### 2. Search for and display cost-saving measures and loans through an API request

- Resources page: `GET /api/resources/search?q=&kind=saving|loan`.
- Searches the curated list in `backend/resources-data.js`: ways to save (subscriptions, food, insurance, phone plan, energy, transit, assistance programs) and loan and debt options (avalanche and snowball, consolidation, balance transfer, credit union loans, payday-loan alternatives, federal student loan repayment and consolidation, refinancing, credit counseling, hardship programs).
- Every word typed must appear in the title, summary, category or keywords. Results link to official sites such as StudentAid.gov, the CFPB and MyCreditUnion.gov.
- The BackEnd has no internet, so the list lives on the server instead of coming from an outside API.

### 3. Curated tips for cutting costs when someone is in a lot of debt

- Tips page: `GET /api/tips`, using the algorithm in `backend/tips.js`.
- It averages income and spending over the last 3 months that have transactions and compares them with the debts entered:
  - **High**: minimum payments are 36% or more of income, total debt is half a year of income or more, or spending is more than income
  - **Moderate**: minimum payments are 20% or more of income, or total debt is a quarter of a year of income or more
  - **Low**: below those levels
- When the level is high or moderate, it picks up to six tips from the person's own data: pay the highest-APR debt first (avalanche), lower credit card interest, student loan repayment options, cut the biggest flexible spending category (Food, Entertainment, Shopping or Transport) by 20% with the dollar amount, see a nonprofit credit counselor, call lenders about hardship programs.
- Each tip links to the matching search on the Resources page.

## How storage works

`backend/store.js` is the only place that talks to the database.

- With `MONGO_URL`, it uses the `mongodb` driver and the database name in `DB_NAME` (default `budgetbuddy`). Users, sessions, challenges, logs, transactions, budgets, and goals are separate collections. Email is unique. Sessions and challenges expire on their `expiresAt` field. A budget is unique per user, month, and category.
- Without `MONGO_URL`, the same operations read and write `data/store.json`. That file is gitignored. It is there so the site can be tried before the database VM is reachable. On the class network, set `MONGO_URL` and the JSON file is not used.

## How logging works

Two copies of each event exist.

- stdout: one JSON object per line, same idea as Milestone 2. On the VM, `journalctl -u bb-backend` shows it. That is the system log.
- The `logs` collection, or the `logs` array in the JSON file: the same event for a known user. Settings reads `GET /api/activity` and shows the last 40 events for that user only. That is the custom log.

Events you should be able to point at in a demo: `password_hashed`, `code_hashed`, `mfa_sent`, `mfa_success`, `mfa_failed`, `login_success`, `login_failed`, `transaction_created`, `transactions_searched`, `budget_saved`, `goal_created`.

## What this maps to in the course list

| Course item | Where it is |
| --- | --- |
| Username and password | Register and login |
| MFA | Authenticator app, `backend/twofactor.js` and `/api/mfa/verify`. Email codes through Resend are built but off on the class network (no internet on the BackEnd). |
| Password hashing | scrypt in `backend/security.js`, and the activity line that says so |
| API search | `GET /api/transactions` and `GET /api/resources/search` |
| System logs | stdout to the journal (`journalctl -u bb-backend`), Nginx, MongoDB and UFW logs |
| Custom logs | The `logs` collection, shown on Settings as "Your activity log" |
| No passwords in logs | Logs say a password or code was hashed and with what, never the value |
| No SQL injection | String checks, no request body spread into a query |
| Three VMs on a VLAN | `docs/network.md`: FrontEnd, BackEnd and Database, with the BackEnd and Database on the private `vmbr1` network |
| Firewall | UFW on all three VMs, rules in `docs/network.md` |

## What was left alone

- The navy and blue visual design.
- scrypt instead of bcrypt. The course list asks for approval before adding tools that are not on it. bcrypt was the example they gave, so hashing stayed inside Node.
- React, Angular, and Vue were not introduced. The pages are still HTML, CSS, and a small script, which matches the milestone 1 pages.
- The systemd unit still runs `node server.js` from the backend directory.

## How to try it while reviewing

```bash
npm install
npm test
PORT=4317 HOST=127.0.0.1 npm start
```

Open the login page. With no Resend key in this environment, a correct password signs you in and the dashboard explains that the email code was skipped. Register, add a transaction, search for its description, set a food budget, and open Settings to see the hash and search events.
