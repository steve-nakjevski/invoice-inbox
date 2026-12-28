# Manual checks

Run these once, at the end.

If you set `WEB_PORT` in `.env`, use that port instead of 8080.

- [ ] **Start the app.** In the repository folder run `docker compose up -d --build`, then open `http://localhost:8080`. The sign-in page appears.
- [ ] **Sign in with the demo password from `.env`.** On `http://localhost:8080/sign-in` enter the e-mail from `DEMO_USER_EMAIL` and the password from `DEMO_USER_PASSWORD`. The invoice list opens.
- [ ] **A wrong password shows a message.** Sign out, then on `http://localhost:8080/sign-in` enter the same e-mail and a wrong password. You stay on the page and see "Email or password is not right."
