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

3. Start the app. The first time takes a few minutes:

   ```
   docker compose up -d --build
   ```

4. Open `http://localhost:8080`. Sign in with the email in `DEMO_USER_EMAIL` (`demo@example.com` unless you changed it) and the password you chose.

Something not working? Run `docker compose logs api`; the last lines say what to fix.

`POSTGRES_PASSWORD` is set on the first start only. To change it later, run `docker compose down -v` (this deletes the stored data) and start the app again.

To stop the app:

```
docker compose down
```

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number, start the app again and open that port instead.
