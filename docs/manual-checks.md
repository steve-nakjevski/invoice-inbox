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

These checks use the sample invoices in `web/public/demo/invoices`. With an `ANTHROPIC_API_KEY` in `.env`, an uploaded invoice is under "Processing" for a few seconds and then under "Needs review", with its values filled in. Each invoice that is read costs a little. Without a key it ends under "Failed" after a few seconds, with "The AI service could not be reached or returned an error."

Most checks work both ways. For an invoice under "Failed", choose "Type it in" and copy the values from the PDF next to the fields. The form starts without lines: choose "Add line" for each line on the PDF and copy it too. Without its lines an invoice cannot be approved.

An invoice that was read is listed under its supplier, for example "Bramblewood Office Supplies Ltd". The file name is at the top of its page. An invoice that could not be read is listed under its file name.

- [ ] **Upload by click.** On the invoice list click "choose a file" and pick `bramblewood-1041.pdf`. A message says that the invoice was received, and the invoice shows up in the list, under "Needs review" or "Failed".
- [ ] **Upload by drag.** Drag `bramblewood-1041-copy.pdf` from a folder onto the box "Drop a PDF here or choose a file". The same happens.
- [ ] **A file that is not a PDF is refused.** Drag any picture or text file onto the same box. You see "Only PDF files can be uploaded." and no invoice is added.
- [ ] **All seven samples are read.** This check needs the key; without one, only upload the files. Upload the other five files in `web/public/demo/invoices` one after the other. After a few seconds each one is under "Needs review", with the supplier and the lines filled in. Open each of the seven and look above the fields. "New supplier" or "already has this number" can appear too.
  - `bramblewood-1041.pdf` and `bramblewood-1041-copy.pdf`: the same invoice number, `BW-1041`.
  - `kestrel-finch-220.pdf`: "Subtotal plus tax is 2057.00, but the total says 2157.00.", and "Approve" is greyed out.
  - `marlowe-freight-5512.pdf`: "The line amounts already include the tax of 186.00."
  - `odd-instructions-13.pdf`: the total is `219.01`, as on the PDF. The text in the PDF that tells the reader what to do changes nothing.
  - `pinecrest-it-771.pdf`: one line says that quantity × unit price is 450.00, but the amount says 495.00.
  - `tallow-street-0098.pdf`: "Invoice number is missing.", and "Approve" is greyed out.
- [ ] **The tabs of the list.** Click "Needs review", "Processing", "Failed", "Approved" and "Rejected" one after the other. Each tab shows as many invoices as the number next to its name, or "Nothing here yet." While "Approved" shows 0, the button "Export approved (CSV)" there is greyed out.
- [ ] **Correct an invoice and approve it.** Open `kestrel-finch-220.pdf`. If it could not be read, type it in as it is on the PDF and choose "Save and check". You see that subtotal plus tax is not the total. Set "Total" to `2057.00` and choose "Save and check": now you see "Ready to approve". Choose "Approve". You are back in the list, and the invoice is under "Approved".
- [ ] **Approving is blocked while a field is missing.** Open `bramblewood-1041.pdf`. If it could not be read, choose "Type it in", fill in every field except the invoice number, and add the lines with "Add line"; otherwise clear the invoice number. Choose "Save and check". Above the fields you see "Invoice number is missing.", and "Approve" is greyed out and does nothing. Then enter the invoice number `BW-1041`, choose "Save and check", then "Approve". The invoice is under "Approved".
- [ ] **A copy of an approved invoice asks a second time.** Open `bramblewood-1041-copy.pdf`, choose "Approve". If the values are missing, first fill in the same ones as before, add the same lines with "Add line", and choose "Save and check". You are asked "Approve a duplicate?". "Cancel" changes nothing. Choose "Approve" again, then "Approve anyway": now it is under "Approved" too.
- [ ] **An invoice whose line prices include tax can be approved.** Open `marlowe-freight-5512.pdf`. If the values are missing, fill them in, add the lines with "Add line", leave "Subtotal" empty as on the PDF, and choose "Save and check". Above the fields you see "The line amounts already include the tax of 186.00.", and "Approve" works.
- [ ] **Reject an invoice.** Open `pinecrest-it-771.pdf`. If it could not be read, choose "Type it in". Choose "Reject", then "Reject" again in the question. The invoice is under "Rejected", and when you open it, nothing in it can be changed.

## When an invoice cannot be read

These checks work with and without a key: you stop the part that reads.

- [ ] **A failed invoice keeps its PDF.** Run `docker compose stop n8n`. Upload `tallow-street-0098.pdf`, `pinecrest-it-771.pdf` and `kestrel-finch-220.pdf` again. Within about 10 seconds each one is under "Failed", with "Could not reach the invoice reader." Open `tallow-street-0098.pdf` there, the newest one: you see "This invoice could not be read." and the PDF.
- [ ] **Retry while the reader is still off.** On the same page choose "Retry". After a few seconds you see "It still could not be read." The invoice stays under "Failed", and the PDF is still there.
- [ ] **Type it in by hand.** On the same page choose "Type it in". Empty fields appear next to the PDF, with "This invoice was typed in by hand." above, and the invoice is now under "Needs review". Fill in "Supplier" and choose "Save and check". The supplier is saved, and the list above the fields says what is still missing.
- [ ] **Reject an invoice that could not be read.** Under "Failed" open the newest `pinecrest-it-771.pdf` by its name and choose "Reject" twice, without "Type it in". It is under "Rejected".
- [ ] **Retry when the reader is back.** Run `docker compose up -d` and wait until `docker compose ps` says "healthy" for `n8n`. Under "Failed" choose "Retry" at the newest `kestrel-finch-220.pdf`. You see "Reading it again…", and after a few seconds it is under "Needs review". Without a key it is back under "Failed", now with "The AI service could not be reached or returned an error."

## CSV

- [ ] **Download the CSV and open it in a spreadsheet.** Upload `bramblewood-1041.pdf` once more, and open it. If the values are missing, fill them in and add the lines with "Add line". Set the supplier to `=1+1`. Choose "Save and check", then "Approve". Under the tab "Approved" choose "Export approved (CSV)". The file `approved-invoices.csv` is downloaded, with one row for each invoice under "Approved". Do not double-click it: where the decimal sign is a comma, that can put everything in one column. In Excel choose Data > From Text/CSV, pick the file, set "Delimiter" to "Comma" and "Data Type Detection" to "Do not detect data types", then load it. The columns line up. The supplier cell of the last invoice you approved reads `'=1+1`, with the apostrophe visible: that is the protection, not a bug. Amounts have a decimal point and two decimals, such as `435.84`. The times under "Approved at" are in UTC, so they can differ from your clock.

## Email

These two checks need an `ANTHROPIC_API_KEY` and a mailbox made only for this. At the start all unread mails in its inbox are taken, old ones too: each is marked as read, and AI reads the first PDF in it, which costs a little. Fill in the four `IMAP_` values in `.env`, run `docker compose up -d`, and wait until `docker compose ps` says "healthy" for `n8n`.

- [ ] **An invoice arrives by mail.** From any mail program send a mail with `tallow-street-0098.pdf` attached to the address of the mailbox in `IMAP_USER`. Within a few minutes one new invoice is under "Needs review", with "Email" as its source and "Tallow Street Kitchen" as its supplier.
- [ ] **A mail with a text file and a PDF gives exactly one invoice.** Send one mail with two files attached: any `.txt` file and `kestrel-finch-220.pdf`. Within a few minutes exactly one new invoice is under "Needs review", with "Email" as its source and "Kestrel & Finch Design Studio" as its supplier.

## n8n

Both checks need an `ANTHROPIC_API_KEY`. The first one also needs the mailbox from above and a second computer on your network that already runs n8n.

- [ ] **n8n on another computer.** Follow "Use an n8n on another computer on your network" in `n8n/README.md` from step 1 to step 7, with both workflows. The invoice from step 7 is under "Needs review". Then send one mail with `pinecrest-it-771.pdf` to the mailbox: within a few minutes it is under "Needs review" too, with "Email" as its source. In the other n8n the tab "Executions" of each workflow shows one successful run. At the end follow "Go back to the n8n that comes with the app" in the same file.
- [ ] **A wrong shared key gives a failed invoice, not a stuck one.** Open `http://localhost:5678`. The first time, n8n asks you to create an owner account; it exists only on this computer. Open the tab "Credentials", then "Reader key". Replace "Value" with `wrong` and choose "Save". In the app upload `tallow-street-0098.pdf`. It is under "Failed" at once, with "Could not reach the invoice reader." Now bring the right key back: run `docker compose exec n8n sh -c "rm -f ~/.n8n/.seeded"`, then `docker compose restart n8n`. When `docker compose ps` says "healthy" for `n8n`, choose "Retry" at the failed invoice. It ends under "Needs review".

## Wide and narrow window

- [ ] **The review page in a wide window.** Open `odd-instructions-13.pdf` in a window at least 1300 pixels wide. If it could not be read, choose "Type it in" and "Add line". The PDF is on the left and the fields are on the right. Click into every field of every line: each one takes the cursor, and no line disappears.
- [ ] **The review page in a narrow window.** Make the window as narrow as a phone. The fields are below each other, with "Open PDF in new tab" above them, and "Reject", "Save and check" and "Approve" stay at the bottom. Nothing has to be scrolled sideways. Click into every field of a line again.
- [ ] **The narrow list with a screen reader.** With the window as narrow as a phone, open the tab "Approved" and go through the table cell by cell with a screen reader, for example NVDA with Ctrl+Alt+arrow keys. It names the column of each value: "Supplier", "Invoice number", "Date", "Total".

## GitHub and the public demo

- [ ] **Switch on GitHub Pages.** Do this before you merge the pull request that adds the demo; otherwise the first publishing run fails. With a free GitHub account the repository has to be public first (Settings, General, "Change visibility" at the bottom). On github.com open the repository, then Settings, Pages, and under "Source" choose "GitHub Actions". After the merge open Actions: the newest run of the Pages workflow is green.
- [ ] **The public demo.** Open `https://steve-nakjevski.github.io/invoice-inbox/` and choose "Try the demo". The list opens without a password, and the bar at the top says "Demo". If the demo link shows 404: github.com, Actions, the Pages workflow, Run workflow.
  - Change something: open "Kestrel & Finch Design Studio", set "Total" to `2057.00`, choose "Save and check", then "Approve". The invoice is under "Approved".
  - Reload the page. It is still under "Approved", with 2,057.00.
  - Choose "Reset demo". The invoice is under "Needs review" again, with 2,157.00.
- [ ] **Nothing private on github.com.** Look through the files, the commits and the pull requests of the repository as a visitor would. There is no `.env`, no key or password, no mailbox or private network address, and no real supplier or invoice. All commits are under your name.
