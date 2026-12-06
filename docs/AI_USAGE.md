# AI usage

An AI coding assistant in Cursor was used while building Milestone 3 on top of the group's existing BudgetBuddy repository (`joycerhee/BudgetBuddy-IT340`).

The assistant kept the Milestone 1 pages and the Milestone 2 Express API, then added:

- Email sign-in codes and password reset through the Resend HTTP API
- Transaction, budget, goal, summary, report, and search routes
- The Transactions, Budgets, Goals, Reports, and Settings pages
- Activity logging that records password hashing without storing the password or the email code
- The file-store fallback used when `MONGO_URL` is not set
- The tests in `backend/test/`

The visual design (colors, type, login and register layout, dashboard cards) comes from the existing `frontend/style.css` and HTML. New pages reuse those styles.

Group members should be able to explain the request flow: browser to Nginx on the FrontEnd VM, Express on the BackEnd VM, MongoDB on the Database VM, and Resend for the email code.
