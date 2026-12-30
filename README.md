# Invoice Inbox

Invoices arrive, AI reads them, you check and approve.

## Run it

You need [Docker](https://docs.docker.com/get-started/get-docker/). Run the commands in the folder that holds this file.

1. Copy the settings file. In the folder that holds this file, run this in PowerShell on Windows, or in a terminal on macOS or Linux. Skip this step if you already have a `.env` file.

   ```
   cp .env.example .env
   ```

2. Open `.env` and fill in three values. Use letters and digits only: Docker changes a value that contains `$` and cuts it off at a space followed by `#`.

   - `POSTGRES_PASSWORD`: a password for the database.
   - `DEMO_USER_PASSWORD`: the password you will sign in with, at least 8 characters.
   - `READER_SHARED_KEY`: random letters and digits, at least 32 characters.

   Two more things are optional. `.env` explains each value.

   - `ANTHROPIC_API_KEY`: your key for the Claude API. With it, AI reads the invoices. Without it every invoice ends under "Failed", and you can type it in by hand.
   - The four `IMAP_` values: a mailbox that receives invoices. Use one made only for this. Without it, invoices arrive by upload only.

3. Start the app. The first time takes several minutes:

   ```
   docker compose up -d --build
   ```

4. Open `http://localhost:8080`. Sign in with the email in `DEMO_USER_EMAIL` (`demo@example.com` unless you changed it) and the password you chose. The part that reads invoices (n8n) needs a little longer on the first start. It is ready when `docker compose ps` says "healthy" for `n8n`.

How the reading works, and how to use your own n8n instead: [n8n/README.md](n8n/README.md).

Something not working? Run `docker compose logs api`; the last lines say what to fix.

`POSTGRES_PASSWORD` is set on the first start only. To change it later, run `docker compose down -v` (this deletes the stored data) and start the app again.

To stop the app:

```
docker compose down
```

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number, start the app again and open that port instead.
