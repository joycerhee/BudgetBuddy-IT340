# AI usage

The course allows AI tools as long as their use is documented. Two AI assistants were used on BudgetBuddy. Every group member tested the result on the class VMs and should be able to explain the request flow: browser, Nginx on the FrontEnd VM, Express on the BackEnd VM, MongoDB on the Database VM.

## Claude (Anthropic), used by Francesco

Milestone 2:

- Generated the first backend, `backend/server.js`: register, login, logout, sessions, scrypt password hashing, NoSQL-injection checks and rate limiting. Later split into the current files by the group.
- Generated the JavaScript that connects `login.html` and `register.html` to the API.
- Walked through installing and securing MongoDB, the `bb-backend` systemd service, the Nginx `/api/` proxy, UFW rules on all three VMs, and moving the BackEnd and Database onto the private `vmbr1` network.

Milestone 3:

- Generated `backend/totp.js` (authenticator-app codes, RFC 6238). Used unchanged.
- Generated the first versions of `backend/tips.js` (the debt-level algorithm and tips) and `backend/resources-data.js` (the curated list of cost-saving measures and loan options). Joyce adapted them into the group's code.
- Reviewed the merged Milestone 3 code before deployment and found that the email-code step cannot work on the isolated BackEnd, so `RESEND_API_KEY` is left empty and the authenticator app is used for MFA.
- Walked through deploying Milestone 3 to the VMs (`docs/DEPLOYMENT.md`) and wrote the corrected network, deployment and change notes in `docs/`.

## Cursor, used by Evan and Joyce

The assistant in Cursor was used while building Milestone 3 on top of the Milestone 2 code. It:

- Split the single `server.js` into `app.js`, `security.js`, `store.js`, `ledger.js`, `debts.js`, `advice.js`, `twofactor.js`, `export.js` and `mail.js`
- Added the transaction, budget, goal, summary, report and search routes
- Added the email sign-in codes and password reset through the Resend HTTP API
- Added the Transactions, Budgets, Goals, Debts, Tips, Resources, Reports, Settings and Forgot password pages
- Added the activity log, the JSON-file storage fallback, CSV export and the tests in `backend/test/`

## What stayed the group's own

- The project idea, the deliverables and the page design (colors, layout, fonts) from Milestone 1 and Joyce's UI refresh
- The Proxmox server, the VMs, Tailscale access and the CPU fix (Evan)
- Choosing what to build, testing it, and deploying and checking it on the VMs
