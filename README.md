# Invoice Inbox

Invoices arrive, AI reads them, you check and approve.

## Run it

You need [Docker](https://docs.docker.com/get-started/get-docker/). Run the commands in the folder that holds this file.

1. Copy the settings file:

   ```
   cp .env.example .env
   ```

2. Open `.env` and fill in three values:

   - `POSTGRES_PASSWORD`: a password for the database.
   - `DEMO_USER_PASSWORD`: the password you will sign in with, at least 8 characters.
   - `READER_SHARED_KEY`: any random text of at least 32 characters.

3. Start the app. The first time takes a few minutes:

   ```
   docker compose up -d --build
   ```

4. Open `http://localhost:8080`. Sign in with the e-mail in `DEMO_USER_EMAIL` (`demo@example.com` unless you changed it) and the password you chose.

To stop the app:

```
docker compose down
```

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number, start the app again and open that port instead.
