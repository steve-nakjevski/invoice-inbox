# Invoice Inbox

Invoices arrive, AI reads them, you check and approve.

![The review page: on the left the waiting invoices, in the middle the PDF of one of them, on the right the values that were read. The total does not match subtotal plus tax, so a red box shows the difference and the Approve button is greyed out.](docs/screenshot.png)

**[Try the demo](https://steve-nakjevski.github.io/invoice-inbox/)**: no account, nothing to install.

The demo runs only in your browser, with made-up invoices. Nothing is sent anywhere, and no AI reads anything there: the values are prepared. "Reset demo" starts it again.

## What it shows

- Invoices come in by email or by upload. AI (the Claude API) reads the supplier, the dates, the amounts and the lines.
- You see the PDF next to the values, correct what is wrong, and approve or reject. Then you go on to the next invoice.
- A bad invoice is stopped: while a value such as the invoice number is missing, or subtotal plus tax is not the total, it cannot be approved.
- You are warned about a new supplier, line prices that already include tax, and a line where quantity × unit price is not the amount. A second invoice from the same supplier with the same number as an approved one needs a second confirmation.
- An invoice that could not be read is not lost: the PDF stays, and you can try again or type the values in. Approved invoices go into a CSV file for your spreadsheet.

## How it works

```
Mailbox or upload     a PDF arrives
       ↓
      n8n             passes it on for reading
       ↓
   Claude API         reads the values
       ↓
   API checks         checks the values and stores them
       ↓
 Review screen        you correct, approve or reject
       ↓
      CSV             the approved invoices, for a spreadsheet
```

Every rule is in the API: n8n only receives and reads. The web app is built with Angular, the API with ASP.NET Core, the database is PostgreSQL, and everything runs with Docker Compose. More about the reading: [n8n/README.md](n8n/README.md).

Good to know:

- "Approved at" in the CSV file is in UTC, not in your local time.
- There is no limit on how many invoices are stored. The list shows up to 200 waiting invoices, those with problems first, up to 200 that are not read yet, the newest 200 approved ones and the newest 200 rejected ones; the CSV file has all approved ones.

## Run it yourself

You need [Docker Desktop](https://docs.docker.com/get-started/get-docker/). On Linux, Docker Engine with Docker Compose is enough. Run the commands in the folder that holds this file.

1. Copy the settings file. Run this in PowerShell on Windows, or in a terminal on macOS or Linux. Skip this step if you already have a `.env` file.

   ```
   cp .env.example .env
   ```

2. Open `.env` and fill in three values. Use letters and digits only: Docker changes a value that contains `$` and cuts it off at a space followed by `#`.

   - `POSTGRES_PASSWORD`: a password for the database.
   - `DEMO_USER_PASSWORD`: the password you will sign in with, at least 8 characters.
   - `READER_SHARED_KEY`: random letters and digits, at least 32 characters.

   Two more things are optional:

   - `ANTHROPIC_API_KEY`: your key for the Claude API. With it, AI reads the invoices, and each one costs a little. Without it no invoice can be read, but you can type the values in by hand.
   - The four `IMAP_` values: a mailbox that receives invoices. Use one made only for this. Without it, invoices arrive by upload only.

3. Start the app. The first time takes several minutes:

   ```
   docker compose up -d --build
   ```

4. Open `http://localhost:8080`. Sign in with the email in `DEMO_USER_EMAIL` (`demo@example.com` unless you changed it) and the password you chose. The part that reads invoices (n8n) needs a little longer on the first start. It is ready when `docker compose ps` says "healthy" for `n8n`.

5. Upload an invoice. Seven made-up ones are in `web/public/demo/invoices/`, most of them with something to catch.

To stop the app:

```
docker compose down
```

Something not working? Run `docker compose logs api`; the last lines say what to fix.

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number, start the app again and open that port instead.

### Settings

All settings are in `.env`. After a change run `docker compose up -d`.

| Name | What it is |
| --- | --- |
| `DEMO_USER_EMAIL` | Email address you sign in with. |
| `DEMO_USER_PASSWORD` | Required. Password you sign in with, at least 8 characters. |
| `READER_SHARED_KEY` | Required. Key that the API and n8n use to recognise each other, at least 32 characters. |
| `N8N_WEBHOOK_URL` | Address of n8n that receives uploaded invoices. |
| `APP_URL_FOR_N8N` | Address n8n uses to call the API for uploaded invoices. |
| `AI_MODEL` | Claude model that reads the invoices. |
| `UPLOAD_MAX_MB` | Largest file you can upload, in megabytes (1 to 15). |
| `POSTGRES_PASSWORD` | Required. Password for the database. Set on the first start only, see below. |
| `WEB_BIND` | Who can open the app: `127.0.0.1` means this computer only. |
| `WEB_PORT` | Port of the web app. |
| `ANTHROPIC_API_KEY` | Optional. Your key for the Claude API. |
| `IMAP_HOST` | Optional. Mail server of the mailbox. |
| `IMAP_PORT` | Optional. Port of the mail server, usually 993. |
| `IMAP_USER` | Optional. User name of the mailbox. |
| `IMAP_PASSWORD` | Optional. Password of the mailbox. |

To change `POSTGRES_PASSWORD` later, run `docker compose down -v` (this deletes the stored data) and start the app again.

## Security

- You sign in with an email and a password. There is one user, taken from `.env`. After five tries in a minute you have to wait; the tries of everybody who comes through the same address are counted together.
- Invoices and their PDFs can be opened only after signing in.
- n8n calls the API with its own secret key.
- Uploads must be PDF files, up to a size limit.
- Text inside an invoice is data, never an instruction. AI only returns values, and the API checks each one. One of the sample invoices contains such a text, so you can try it.
- The app is made for one computer. `WEB_BIND=0.0.0.0` opens it to your network: use it only on a private network you trust. The connection is not encrypted, so someone listening in can read the password, the invoices and the shared key. Never forward the port to the internet.

## What is not included

Several users, registration, password reset, roles, connections to accounting software, payments, taking photos of invoices or using a phone camera, and languages other than English.

## Tests

The tests use saved AI answers: they need no key and cost nothing.

The API, in the folder that holds this file. You need the [.NET 11 SDK](https://dotnet.microsoft.com/download), and Docker must be running:

```
dotnet test --solution api/InvoiceInbox.slnx
```

The web app, in the `web` folder. You need [Node.js](https://nodejs.org/); [web/README.md](web/README.md) says which versions, and how to run the demo on your computer:

```
npm ci
npx ng test --watch=false
```

## Licence

[MIT](LICENSE)
