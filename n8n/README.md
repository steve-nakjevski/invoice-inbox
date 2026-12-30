# The n8n part

[n8n](https://n8n.io) is a tool that runs workflows: small chains of steps. Here it receives the invoices and has AI (the Claude API) read them. The app checks and stores the result.

1. [What the two workflows do](#what-the-two-workflows-do)
2. [The n8n that comes with the app](#the-n8n-that-comes-with-the-app)
3. [Use an n8n on another computer on your network](#use-an-n8n-on-another-computer-on-your-network)

## What the two workflows do

**Invoice upload** (`workflows/invoice-upload.json`)

```
You upload a PDF -> the app stores it and sends it to n8n -> AI reads it
-> n8n sends the values back -> the app checks them -> you review them
```

**Invoice mailbox** (`workflows/invoice-mailbox.json`)

```
A mail arrives -> n8n takes the first PDF in it and sends it to the app -> the app stores it -> AI reads it
-> n8n sends the values back -> the app checks them -> you review them
```

If the reading fails, the invoice is in the list under "Not read yet", with the mark "Failed". Open it to try again or to type the values in.

## The n8n that comes with the app

There is nothing to set up. `docker compose up -d --build` starts n8n too, with both workflows and the settings from `.env`. The first start of n8n takes a minute or more; it is ready when `docker compose ps` says "healthy" for `n8n`. An invoice uploaded before n8n is ready fails with "Could not reach the invoice reader."; choose "Retry" a little later.

Run all commands in this part in the folder that holds `docker-compose.yml`.

**The AI key.** Put it in `.env` as `ANTHROPIC_API_KEY`. Without a key, an uploaded invoice fails after a few seconds with "The AI service could not be reached or returned an error." A wrong key or a wrong `AI_MODEL` shows the same message. The cause is in `docker compose logs api`.

**The mailbox.** It is optional. Fill in the four `IMAP_` values in `.env`; [`.env.example`](../.env.example) explains each one.

- Use a mailbox made only for this. At every start n8n takes all unread mails in the inbox, old ones too, and after that each new one. Every mail it takes is marked as read, whatever it contains, and AI reads the first PDF in it, which costs a little.
- One mail gives one invoice: the first PDF, attached or placed inside the text. All other files are ignored.
- The PDF must be in the mail itself. Forward a mail normally, not as an attachment.
- A mail that the app could not take shows only in n8n, under "Executions". To try it again, mark it as unread in the mailbox and run `docker compose restart n8n`.
- No invoices from mails? With a wrong password or server name, `docker compose logs n8n` says "There was a problem activating the workflow", and "Invoice mailbox" has a red dot on the start page of n8n. `docker compose ps` still says "healthy".

**After a change**

| You changed | Run |
| --- | --- |
| a value in `.env` | `docker compose up -d` |
| a file in `n8n/workflows` | `docker compose restart n8n` |

**Look inside.** Open `http://localhost:5678` on the computer that runs the app. The first person to open it creates the owner account, which exists only in this n8n. "Executions" lists the runs. n8n keeps about three days and about 100 of them, with the mails and PDFs in them. The runs of "Invoice upload" also hold the shared key (`READER_SHARED_KEY`) in clear text.

**Undo changes made in the editor.** n8n does not notice by itself that you changed a workflow or a credential there. These two commands bring back the workflows from the files and the credentials from `.env`:

```
docker compose exec n8n sh -c "rm -f ~/.n8n/.seeded"
docker compose restart n8n
```

## Use an n8n on another computer on your network

For when you already run n8n on another machine at home or in the office.

> **Only on a private network you trust.** These steps let everyone on your network open the sign-in page of the app. The connection is not encrypted: someone who listens in on the network can read your sign-in password, the invoices and the shared key, and with that key send invoices to the app. Never forward the port to the internet. [How to go back](#go-back-to-the-n8n-that-comes-with-the-app) is below.

Before you start:

- The other n8n must have the same major version as the one in `docker-compose.yml` (3), and other computers must be able to open it.
- An n8n hosted on the internet cannot reach an app on a home computer. That is not covered here.
- Port 8080 below is the port of the app. If you changed `WEB_PORT` in `.env`, use that number instead in steps 2, 3, 5, 6 and 7. The address `http://api:8080` always stays as it is.
- The commands for the computer that runs the app are for Windows.

### 1. Find the addresses

On the computer that runs the app, open PowerShell and run:

```
ipconfig
```

Note the "IPv4 Address" of the network you use. Below it is called `<app-computer>`. The address of the computer that runs n8n is called `<n8n-computer>`. Replace both, including the angle brackets.

### 2. Change three values in `.env`

```
WEB_BIND=0.0.0.0
APP_URL_FOR_N8N=http://<app-computer>:8080
N8N_WEBHOOK_URL=http://<n8n-computer>:5678/webhook/invoice-upload
```

The first lets other computers reach the app. The second tells n8n where the app is. The third tells the app where n8n is.

### 3. Open the port in the Windows Firewall

On the computer that runs the app, right-click PowerShell in the Start menu, choose "Run as administrator", and run:

```
New-NetFirewallRule -DisplayName "Invoice Inbox" -Direction Inbound -Protocol TCP -LocalPort 8080 -Profile Private -Action Allow
```

The rule works only on networks that Windows treats as private. This must print `Private`:

```
(Get-NetConnectionProfile).NetworkCategory
```

If it prints `Public`, change the network to private in the Windows network settings, but only if you trust it.

### 4. Start the app without its own n8n

In the folder that holds `docker-compose.yml`:

```
docker compose stop n8n
docker compose up -d db api web
```

From now on always start the app with the second command. A plain `docker compose up -d` also starts the app's own n8n, and then two of them read the same mailbox.

### 5. Test both directions

On the computer that runs n8n (in Windows PowerShell type `curl.exe` instead of `curl`):

```
curl http://<app-computer>:8080/api/health
```

This must print `{"status":"ok"}`. If you see "502 Bad Gateway", the app is still starting: try again after a few seconds.

On the computer that runs the app, in PowerShell:

```
curl.exe -s -o NUL -w "%{http_code}" http://<n8n-computer>:5678/healthz
```

This must print `200`. Go on only when both work.

### 6. Set up the other n8n

The names of the buttons are those of n8n 3.7.6. Create the credentials first and import the workflows after that.

**Create the credentials.** On the start page open the tab "Credentials". For each row choose "Create credential", pick the type, and choose "Continue". Click the title to change the name, fill in the fields, and choose "Save".

| Type | Name | Fields |
| --- | --- | --- |
| Anthropic | `Claude API key` | API Key: your key for the Claude API |
| Header Auth | `Reader key` | Name: `X-Api-Key`. Value: the value of `READER_SHARED_KEY` in `.env` |
| IMAP (only for mail) | `Invoice mailbox` | User, Password, Host and Port of the mailbox. Leave "SSL/TLS" on for port 993 |

**Import the upload workflow.** You need the file `n8n/workflows/invoice-upload.json` on the computer where you open n8n.

1. Choose "Create workflow". Open the menu "..." next to the name of the workflow, choose "Import JSON" and pick the file. n8n may ask where the file comes from. Choose "Skip".
2. Check the credential in each of these nodes. Double-click the node, look at the field, and close the node with the X. n8n fills in a credential by itself, and it can be the wrong one if you have several of the same type.

   | Node | Credential |
   | --- | --- |
   | Receive invoice | `Reader key` |
   | Read invoice | `Claude API key` |
   | Send answer | `Reader key` |
   | Report failure | `Reader key` |

3. Choose "Publish" at the top right, then "Publish" again in the window that opens.

**Import the mailbox workflow** (only for mail). Import `n8n/workflows/invoice-mailbox.json` in the same way.

1. Double-click "Config" and set `apiBaseUrl` to `http://<app-computer>:8080`. The upload workflow does not need this, because the app sends its address with every PDF.
2. Check the credentials:

   | Node | Credential |
   | --- | --- |
   | Email Trigger (IMAP) | `Invoice mailbox` |
   | Register invoice | `Reader key` |
   | Read invoice | `Claude API key` |
   | Send answer | `Reader key` |
   | Report failure | `Reader key` |

3. Publish it. n8n then takes all unread mails in the inbox, old ones too.

> **Do not put a workflow from your own n8n back into this repository** without setting `apiBaseUrl` in "Config" back to `http://api:8080`. Otherwise you publish an address of your private network.

### 7. Try it

Open `http://localhost:8080` and upload `bramblewood-1041.pdf` from `web/public/demo/invoices`. After a few seconds the list shows its supplier and its total.

### When it does not work

For an upload, first run `docker compose logs api` in the folder that holds `docker-compose.yml`. Look for "could not be handed to the reader".

After you change a value in `.env`, run `docker compose up -d db api web` in the same folder. The change counts only after that.

| What you see | Cause | What to do |
| --- | --- | --- |
| The invoice fails at once with "Could not reach the invoice reader." The log says `HttpRequestException`. | n8n is not running, or its address is wrong. | Check `N8N_WEBHOOK_URL` (step 2) and repeat the second test in step 5. |
| The same message, but only after about 10 seconds. The log says `TaskCanceledException`. | No answer from the other computer: a firewall on the n8n computer blocks port 5678, the computer is off, or the address is wrong. | Allow port 5678 in the firewall of the n8n computer, check `N8N_WEBHOOK_URL` (step 2), and repeat the second test in step 5. |
| The same message, at once. The log says `status 404`. | The upload workflow is not published, or the path at the end of `N8N_WEBHOOK_URL` is wrong. | Publish it (step 6). Check that the address ends with `/webhook/invoice-upload` (step 2). |
| The same message, at once. The log says `status 403`. n8n shows no run. | The keys differ. | Set the value of `Reader key` in n8n to `READER_SHARED_KEY` from `.env`. |
| The invoice fails with "The AI service could not be reached or returned an error." | The AI key or the model name is wrong, or the AI service is not available. | The log of the app has the reason, in a line with "reported a problem". |
| The invoice keeps the mark "Processing". In n8n the run failed at "Send answer" or "Report failure". | n8n cannot reach the app, or that node has the wrong credential. | Check `APP_URL_FOR_N8N` (step 2), the first test in step 5, and the credentials (step 6). After 5 minutes you can choose "Retry" on its page. |
| A mail gives no invoice. In n8n the run failed at "Not registered". | The app refused the PDF, or n8n could not reach the app. | Open the failed run; it says why. "Authorization failed" means a wrong `Reader key`. For a connection error check `apiBaseUrl` in "Config" (step 6). To try the mail again, mark it as unread in the mailbox, then unpublish the workflow (arrow next to "Published") and publish it again. |
| A mail gives no invoice, and n8n shows no run. | The mailbox workflow is not published, or n8n cannot open the mailbox. Then "Publish" has a red dot. | Check the credential `Invoice mailbox`, then publish again. |

You find the runs in n8n under the tab "Executions" of each workflow.

### Go back to the n8n that comes with the app

1. In the other n8n, open each workflow you published, open the arrow next to "Published" at the top right, and choose "Unpublish". Otherwise the mailbox workflow keeps taking mails from the mailbox.
2. If you do not use that n8n for the app any more, delete these there:
   - Both workflows. Their runs are deleted with them; they hold invoices, mails and the shared key in clear text. Open each workflow and choose "Archive" in the menu "..." next to its name. Then, on the start page, open the filter next to "Sort by", tick "Show archived workflows", and choose "Delete" in the menu "..." of each one. If you keep the workflows, set a new `READER_SHARED_KEY` in the next step.
   - The credentials from step 6, under the tab "Credentials". They hold your AI key, the shared key and the password of the mailbox.
3. In `.env`, set `WEB_BIND`, `APP_URL_FOR_N8N` and `N8N_WEBHOOK_URL` back to the values in `.env.example`.
4. In the folder that holds `docker-compose.yml`, run `docker compose up -d`.
5. In PowerShell as administrator, remove the firewall rule:

   ```
   Remove-NetFirewallRule -DisplayName "Invoice Inbox"
   ```

6. If you changed the network from public to private in step 3, change it back in the Windows network settings.
