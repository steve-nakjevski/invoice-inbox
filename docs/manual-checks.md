# Manual checks

Run these once, at the end.

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number and use that port in the addresses below.

- [ ] **Start the app.** In the repository folder run `docker compose up -d --build`, then open `http://localhost:8080`. The sign-in page appears.
- [ ] **Sign in with the demo password from `.env`.** On `http://localhost:8080/sign-in` enter the email from `DEMO_USER_EMAIL` and the password from `DEMO_USER_PASSWORD`. The invoice list opens.
- [ ] **Reloading keeps you signed in.** While signed in, reload the page. The invoice list stays.
- [ ] **A wrong password shows a message.** Sign out, then on `http://localhost:8080/sign-in` enter the same email and a wrong password. You stay on the page and see "Email or password is not right."
- [ ] **Open the exported CSV in a spreadsheet.** Approve a few invoices, one of them with a supplier name that looks like a formula, such as `=1+1`. While signed in, open `http://localhost:8080/api/invoices/export.csv`. Do not double-click the downloaded file: where the decimal sign is a comma, that can put everything in one column. Import it as text with comma as the separator instead (in Excel: Data > From Text/CSV, delimiter Comma). The columns line up, and the formula-looking supplier shows as text.
