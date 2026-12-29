# Manual checks

Run these once, at the end.

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number and use that port in the addresses below.

- [ ] **Start the app.** In the repository folder run `docker compose up -d --build`, then open `http://localhost:8080`. The sign-in page appears.
- [ ] **Sign in with the demo password from `.env`.** On `http://localhost:8080/sign-in` enter the email from `DEMO_USER_EMAIL` and the password from `DEMO_USER_PASSWORD`. The invoice list opens.
- [ ] **Reloading keeps you signed in.** While signed in, reload the page. The invoice list stays.
- [ ] **A wrong password shows a message.** Sign out, then on `http://localhost:8080/sign-in` enter the same email and a wrong password. You stay on the page and see "Email or password is not right."
- [ ] **Open the exported CSV in a spreadsheet.** Upload `bramblewood-1041.pdf` and `marlowe-freight-5512.pdf` from `web/public/demo/invoices`. An upload that ends as failed works too: choose "Type it in" for it and fill in the fields. Open the first under the tab "Needs review", change the supplier to `=1+1`, choose "Save and check", then "Approve". Do the same for the second, but keep its normal supplier name. While signed in, open `http://localhost:8080/api/invoices/export.csv`. Do not double-click the downloaded file: where the decimal sign is a comma, that can put everything in one column. In Excel choose Data > From Text/CSV, pick the file, set "Delimiter" to "Comma" and "Data Type Detection" to "Do not detect data types", then load it. The columns line up. The supplier cell of the first invoice reads `'=1+1`, with the apostrophe visible: that is the protection, not a bug. Amounts have a decimal point and two decimals, such as `260.00`.
