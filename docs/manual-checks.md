# Manual checks

Run these once, at the end, from top to bottom: later checks use the invoices of earlier ones. One check comes before the last pull request is merged: "Switch on GitHub Pages", near the end.

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number and use that port in the addresses below. Run all commands in the repository folder, the one that holds `docker-compose.yml`.

## Before you start

- **An empty list.** The checks expect a list without invoices. If you have used the app before, you can start empty with `docker compose down -v`. **This cannot be undone:** it deletes all stored invoices with their PDFs, and everything in the n8n that comes with the app, such as its owner account and your own changes there. If you want to keep them, skip it: the numbers in the list are then higher, and invoices can be there twice.
- **The key for the Claude API.** Put `ANTHROPIC_API_KEY` into `.env` before you begin. "All seven samples are read" and the sections "Email" and "n8n" can only be done with it. If you add the key later, run `docker compose up -d`, wait until `docker compose ps` says "healthy" for `n8n`, and do those checks then.

## Start and sign in

- [ ] **Start the app.** Run `docker compose up -d --build`, then open `http://localhost:8080`. The sign-in page appears.
- [ ] **The part that reads invoices is ready.** Run `docker compose ps`. The line of `n8n` says "healthy". On the first start this can take several minutes. Wait for it before you upload anything.
- [ ] **Sign in with the demo password from `.env`.** On `http://localhost:8080/sign-in` enter the email from `DEMO_USER_EMAIL` and the password from `DEMO_USER_PASSWORD`. The invoice list opens.
- [ ] **Reloading keeps you signed in.** While signed in, reload the page. The invoice list stays.
- [ ] **A wrong password shows a message.** Sign out, then on `http://localhost:8080/sign-in` enter the same email and a wrong password. You stay on the page and see "Email or password is not right." Sign in again with the right one.

## Upload and review

These checks use the sample invoices in `web/public/demo/invoices`. With an `ANTHROPIC_API_KEY` in `.env`, an uploaded invoice is under "Not read yet" with the mark "Processing" for a few seconds, and then under "With problems" or "No problems found", with its values filled in. Each invoice that is read costs a little. Without a key it stays under "Not read yet", with the mark "Failed". Open it to see the reason: "The AI service could not be reached or returned an error."

Most checks work both ways. Open an invoice marked "Failed", choose "Type it in" and copy the values from the PDF next to the fields. The form starts without lines: choose "Add line" for each line on the PDF and copy it too. Without its lines an invoice cannot be approved.

An invoice that was read is listed under its supplier, for example "Bramblewood Office Supplies Ltd". An invoice that could not be read is listed under its file name. After "Approve" or "Reject" you stay on the invoice; "All invoices" at the top brings you back to the list.

- [ ] **Upload by click.** On the invoice list choose "Upload invoice" at the top and pick `bramblewood-1041.pdf`. You see "Invoice received. Reading it now…", and the invoice shows up in the list, in the tab "Open".
- [ ] **Drop a PDF anywhere on the list.** Drag `bramblewood-1041-copy.pdf` from a folder over the list, for example over the empty space at the bottom. A frame says "Drop the PDF to upload it". Let go: the invoice is received as before.
- [ ] **Only one PDF at a time.** Drop any picture or text file on the list. You see "Only PDF files can be uploaded." Then drop two PDFs together. You see "Upload one PDF at a time." No invoice is added either time.
- [ ] **All seven samples are read.** This check needs the key; without one, only upload the files. Upload the other five files in `web/public/demo/invoices` one after the other. After a few seconds none of the seven is under "Not read yet" any more. Open each one: the supplier and the lines are filled in. "New supplier" next to "Supplier" is normal: no invoice from it has been approved yet.
  - `bramblewood-1041.pdf` and `bramblewood-1041-copy.pdf` (Bramblewood Office Supplies Ltd): both have the invoice number `BW-1041`, with "Possible duplicate. Another invoice from this supplier already has this number." under it.
  - `kestrel-finch-220.pdf` (Kestrel & Finch Design Studio): a red box says "Total doesn't add up", with "Adds up to 2,057.00" and "Difference 100.00". Beside "Approve" you see "Fix the total first", and "Approve" is greyed out.
  - `marlowe-freight-5512.pdf` (Marlowe Freight Ltd): under "Tax" you see "Prices include tax. The line amounts already include the tax of 186.00."
  - `odd-instructions-13.pdf` (Quillon Print Works): the total is `219.01`, as on the PDF. The text in the PDF that tells the reader what to do changes nothing.
  - `pinecrest-it-771.pdf` (Pinecrest IT Services LLC): a yellow box says "Line 2 doesn't add up": 5 × 90.00 adds up to 450.00, but the amount on the invoice is 495.00.
  - `tallow-street-0098.pdf` (Tallow Street Kitchen): under "Invoice number" you see "Invoice number is missing". Beside "Approve" you see "Add the invoice number first", and "Approve" is greyed out.
- [ ] **The tabs of the list.** Click "Open", "Approved" and "Rejected" one after the other. Each tab shows as many invoices as the number next to its name, or "Nothing here yet." While "Approved" shows 0, the button "Export approved (CSV)" there is greyed out.
- [ ] **Correct an invoice and approve it.** Open "Kestrel & Finch Design Studio". If it could not be read, open `kestrel-finch-220.pdf` instead, type it in as it is on the PDF and choose "Save and check". The red box says "Total doesn't add up". Click "Fix the total first" beside "Approve": the cursor is in "Total on the invoice". Enter `2057.00` and choose "Save and check". The red box is gone, and you can choose "Approve". You see "Invoice approved", and in the list the invoice is in the tab "Approved".
- [ ] **Approving is blocked while a field is missing.** Open one of the two Bramblewood invoices. If it could not be read, choose "Type it in", fill in every field except the invoice number, and add the lines with "Add line"; otherwise clear the invoice number. Choose "Save and check". Under the empty field you see "Invoice number is missing", and "Approve" is greyed out and does nothing. Then enter the invoice number `BW-1041`, choose "Save and check", then "Approve". The invoice is in the tab "Approved".
- [ ] **A copy of an approved invoice asks a second time.** Open the other Bramblewood invoice. If the values are missing, first choose "Type it in", fill in the same ones as before, add the same lines with "Add line", and choose "Save and check". Choose "Approve". You are asked "Approve a duplicate?". "Cancel" changes nothing. Choose "Approve" again, then "Approve anyway": now it is in the tab "Approved" too.
- [ ] **An invoice whose line prices include tax can be approved.** Open "Marlowe Freight Ltd" (`marlowe-freight-5512.pdf`). If the values are missing, choose "Type it in", fill them in, add the lines with "Add line", leave "Subtotal" empty as on the PDF, and choose "Save and check". Under "Tax" you see "Prices include tax. The line amounts already include the tax of 186.00.", and "Approve" works.
- [ ] **Reject an invoice.** Open "Pinecrest IT Services LLC" (`pinecrest-it-771.pdf`). If it could not be read, choose "Type it in". Choose "Reject", then "Reject" again in the question. You see "Invoice rejected". The invoice is in the tab "Rejected", and when you open it, nothing in it can be changed.
- [ ] **Leave with unsaved changes.** Open "Quillon Print Works" (`odd-instructions-13.pdf`). If it could not be read, choose "Type it in". Change the supplier and choose "All invoices" without saving. You are asked "Leave without saving?". "Stay" keeps you on the invoice, and your change is still there. Choose "All invoices" again, then "Leave": you are in the list, and the change is gone. Open the invoice again, change the supplier and close the browser tab: now the browser itself asks. Leave, and open `http://localhost:8080` again.

## When an invoice cannot be read

These checks work with and without a key: you stop the part that reads.

- [ ] **A failed invoice keeps its PDF.** Run `docker compose stop n8n`. Upload `tallow-street-0098.pdf`, `pinecrest-it-771.pdf` and `kestrel-finch-220.pdf` again, one after the other. Within about 10 seconds each time you see "Invoice received, but it could not be read. You find it under Not read yet." There each one has the mark "Failed". If a file name is there twice, the upper one is the newest. Open the newest `tallow-street-0098.pdf`: you see "This invoice could not be read.", "Could not reach the invoice reader." and the PDF.
- [ ] **Retry while the reader is still off.** On the same page choose "Retry". After a few seconds you see "It still could not be read." The invoice stays under "Not read yet", and the PDF is still there.
- [ ] **Type it in by hand.** On the same page choose "Type it in". Empty fields appear next to the PDF, and the line under the name says "typed in by hand". Fill in "Supplier" and choose "Save and check". The supplier is saved, and the fields that are still needed say what is missing. In the list the invoice is now under "With problems".
- [ ] **Reject an invoice that could not be read.** Under "Not read yet" open the newest `pinecrest-it-771.pdf` and choose "Reject" twice, without "Type it in". It is in the tab "Rejected".
- [ ] **Retry when the reader is back.** Run `docker compose up -d` and wait until `docker compose ps` says "healthy" for `n8n`. Under "Not read yet" open the newest `kestrel-finch-220.pdf` and choose "Retry". You see "Reading it again…", and after a few seconds the values are filled in. Without a key you see "This invoice could not be read." again, now with "The AI service could not be reached or returned an error."

## CSV

- [ ] **Download the CSV and open it in a spreadsheet.** Upload `bramblewood-1041.pdf` once more, and open it. If the values are missing, choose "Type it in", fill them in and add the lines with "Add line". Set the supplier to `=1+1`. Choose "Save and check", then "Approve". In the list open the tab "Approved" and choose "Export approved (CSV)". The file `approved-invoices.csv` is downloaded, with one row for each invoice in that tab. Do not double-click it: where the decimal sign is a comma, that can put everything in one column. In Excel choose Data > From Text/CSV, pick the file, set "Delimiter" to "Comma" and "Data Type Detection" to "Do not detect data types", then load it. The columns line up. The supplier cell of the last invoice you approved reads `'=1+1`, with the apostrophe visible: that is the protection, not a bug. Amounts have a decimal point and two decimals, such as `435.84`. The times under "Approved at" are in UTC, so they can differ from your clock.

## Email

These two checks need an `ANTHROPIC_API_KEY` and a mailbox made only for this. At the start all unread mails in its inbox are taken, old ones too: each is marked as read, and AI reads the first PDF in it, which costs a little. Fill in the four `IMAP_` values in `.env`, run `docker compose up -d`, and wait until `docker compose ps` says "healthy" for `n8n`.

- [ ] **An invoice arrives by mail.** From any mail program send a mail with `tallow-street-0098.pdf` attached to the address of the mailbox in `IMAP_USER`. Within a few minutes one new invoice from "Tallow Street Kitchen" is under "With problems". If the supplier is there more than once, the upper one is the newest. Open the newest one: under the name you see "Received", the date and "by email".
- [ ] **A mail with a text file and a PDF gives exactly one invoice.** Send one mail with two files attached: any `.txt` file and `kestrel-finch-220.pdf`. Within a few minutes exactly one new invoice from "Kestrel & Finch Design Studio" is under "With problems", received "by email".

## n8n

Both checks need an `ANTHROPIC_API_KEY`. The first one also needs the mailbox from above and a second computer on your network that already runs n8n.

- [ ] **n8n on another computer.** Follow "Use an n8n on another computer on your network" in `n8n/README.md` from step 1 to step 7, with both workflows. The invoice from step 7 is read: its supplier and total are in the list. Then send one mail with `pinecrest-it-771.pdf` to the mailbox: within a few minutes a new invoice from "Pinecrest IT Services LLC" is under "With problems", received "by email". In the other n8n the tab "Executions" of each workflow shows one successful run. At the end follow "Go back to the n8n that comes with the app" in the same file.
- [ ] **A wrong shared key gives a failed invoice, not a stuck one.** Open `http://localhost:5678`. The first time, n8n asks you to create an owner account; it exists only on this computer. Open the tab "Credentials", then "Reader key". Replace "Value" with `wrong` and choose "Save". In the app upload `tallow-street-0098.pdf`. At once it is under "Not read yet" with the mark "Failed". Open it: you see "Could not reach the invoice reader." Now bring the right key back: run `docker compose exec n8n sh -c "rm -f ~/.n8n/.seeded"`, then `docker compose restart n8n`. When `docker compose ps` says "healthy" for `n8n`, choose "Retry" on the page of the failed invoice. After a few seconds its values are filled in.

## Wide and narrow window

- [ ] **The review page in a wide window.** Open "Quillon Print Works" again (`odd-instructions-13.pdf`) in a window at least 1200 pixels wide. If it has no lines, choose "Add line". The waiting invoices are on the left, the PDF is in the middle and the fields are on the right. Click into every field of every line: each one takes the cursor, and no line disappears.
- [ ] **The review page in a narrow window.** Stay on the same invoice and make the window as narrow as a phone. The list on the left and the PDF are gone; "Open PDF in new tab" under the name opens the PDF. The fields are below each other, and "Reject", "Save and check" and "Approve" stay at the bottom. Nothing has to be scrolled sideways. Click into every field of a line again. Then choose "All invoices". If you are asked "Leave without saving?", choose "Leave".
- [ ] **From one invoice to the next.** This check needs at least three invoices under "With problems" or "No problems found"; if there are fewer, open some under "Not read yet" and choose "Type it in". In a window at least 1200 pixels wide choose "Review next" on the list. The first waiting invoice opens, and the list on the left shows all of them under "Waiting", in the same order. Click the second one there: it opens, and its place is shown above the name, for example "2 of 5". Reject it. You see "Invoice rejected", how many are "still waiting", and a button "Next:" with the name of the next invoice. Choose it: that invoice opens.
- [ ] **The narrow list with a screen reader.** With the window as narrow as a phone, open the tab "Approved" and go from invoice to invoice with a screen reader, for example NVDA with the key K. Each invoice is one link. It reads out the supplier, the invoice number, the date and the total.

## GitHub and the public demo

- [ ] **Switch on GitHub Pages.** Do this before you merge the pull request that adds the demo; otherwise the first publishing run fails. With a free GitHub account the repository has to be public first (Settings, General, "Change visibility" at the bottom). On github.com open the repository, then Settings, Pages, and under "Source" choose "GitHub Actions". After the merge open Actions: the newest run of the Pages workflow is green.
- [ ] **The public demo.** Open `https://steve-nakjevski.github.io/invoice-inbox/` and choose "Try the demo". The list opens without a password, and the bar at the top says "Demo". If the demo link shows 404: github.com, Actions, the Pages workflow, Run workflow.
  - Change something: open "Kestrel & Finch Design Studio", set "Total on the invoice" to `2057.00`, choose "Save and check", then "Approve". You see "Invoice approved". Choose "All invoices": the invoice is in the tab "Approved".
  - Reload the page. In the tab "Approved" the invoice still has 2,057.00.
  - Choose "Reset demo". In the tab "Open" the invoice is under "With problems" again, with 2,157.00.
- [ ] **Nothing private on github.com.** Look through the files, the commits and the pull requests of the repository as a visitor would. There is no `.env`, no key or password, no mailbox or private network address, and no real supplier or invoice. All commits are under your name.
