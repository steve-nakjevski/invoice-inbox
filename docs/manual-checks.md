# Manual checks

Run these once, at the end.

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number and use that port in the addresses below. Run all commands in the repository folder, the one that holds `docker-compose.yml`.

- [ ] **Start the app.** Run `docker compose up -d --build`, then open `http://localhost:8080`. The sign-in page appears.
- [ ] **Sign in with the demo password from `.env`.** On `http://localhost:8080/sign-in` enter the email from `DEMO_USER_EMAIL` and the password from `DEMO_USER_PASSWORD`. The invoice list opens.
- [ ] **Reloading keeps you signed in.** While signed in, reload the page. The invoice list stays.
- [ ] **A wrong password shows a message.** Sign out, then on `http://localhost:8080/sign-in` enter the same email and a wrong password. You stay on the page and see "Email or password is not right."

- [ ] **The part that reads invoices is ready.** Run `docker compose ps`. The line of `n8n` says "healthy". On the first start this can take several minutes. Wait for it before the next checks.

The next checks use the sample invoices in `web/public/demo/invoices`. With an `ANTHROPIC_API_KEY` in `.env`, an uploaded invoice is under "Processing" for a few seconds and then under "Needs review", with its values filled in. Without a key it ends under "Failed" after a few seconds, with "The AI service could not be reached or returned an error." The checks work both ways. For an invoice under "Failed", choose "Type it in" and copy the values from the PDF next to the fields. The form starts without lines: choose "Add line" for each line on the PDF and copy it too. Without its lines an invoice cannot be approved.

- [ ] **Upload by click.** On the invoice list click "choose a file" and pick `bramblewood-1041.pdf`. A message says that the invoice was received, and the invoice shows up in the list, under "Needs review" or "Failed".
- [ ] **Upload by drag.** Drag `bramblewood-1041-copy.pdf` from a folder onto the box "Drop a PDF here or choose a file". The same happens.
- [ ] **A file that is not a PDF is refused.** Drag any picture or text file onto the same box. You see "Only PDF files can be uploaded." and no invoice is added.
- [ ] **The tabs of the list.** Click "Needs review", "Processing", "Failed", "Approved" and "Rejected" one after the other. Each tab shows as many invoices as the number next to its name, or "Nothing here yet." While "Approved" shows 0, the button "Export approved (CSV)" there is greyed out.
- [ ] **Approving is blocked while a field is missing.** Open `bramblewood-1041.pdf`. If it could not be read, choose "Type it in", fill in every field except the invoice number, and add the lines with "Add line"; otherwise clear the invoice number. Choose "Save and check". Above the fields you see "Invoice number is missing.", and "Approve" is greyed out and does nothing.
- [ ] **The review screen in a wide window.** Keep that invoice open in a window at least 1300 pixels wide. The PDF is on the left and the fields are on the right. Click into every field of every line: each one takes the cursor, and no line disappears.
- [ ] **The review screen in a narrow window.** Make the window as narrow as a phone. The fields are below each other, with "Open PDF in new tab" above them, and "Reject", "Save and check" and "Approve" stay at the bottom. Nothing has to be scrolled sideways. Click into every field of a line again.
- [ ] **Approve an invoice.** Enter the invoice number `BW-1041`, choose "Save and check", then "Approve". You are back in the list, and the invoice is under "Approved".
- [ ] **A copy of an approved invoice asks a second time.** Open `bramblewood-1041-copy.pdf`, choose "Approve". If the values are missing, first fill in the same ones as before, add the same lines with "Add line", and choose "Save and check". You are asked "Approve a duplicate?". "Cancel" changes nothing. Choose "Approve" again, then "Approve anyway": now it is under "Approved" too.
- [ ] **An invoice whose line prices include tax can be approved.** Upload `marlowe-freight-5512.pdf`, and open it. If the values are missing, fill them in, add the lines with "Add line", leave "Subtotal" empty as on the PDF, and choose "Save and check". Above the fields you see "The line amounts already include the tax of 186.00.", and "Approve" works.
- [ ] **Reject an invoice.** Upload `pinecrest-it-771.pdf` and open it. If it could not be read, choose "Type it in". Choose "Reject", then "Reject" again in the question. The invoice is under "Rejected", and when you open it, nothing in it can be changed.
- [ ] **Reject an invoice that could not be read.** Upload `kestrel-finch-220.pdf`. If it ends under "Failed", open it there by its name and choose "Reject" twice, without "Type it in". It is under "Rejected". If it was read, skip this check.
- [ ] **The narrow list with a screen reader.** With the window as narrow as a phone, open the tab "Approved" and go through the table cell by cell with a screen reader, for example NVDA with Ctrl+Alt+arrow keys. It names the column of each value: "Supplier", "Invoice number", "Date", "Total".
- [ ] **Download the CSV and open it in a spreadsheet.** Upload `bramblewood-1041.pdf` once more, and open it. If the values are missing, fill them in and add the lines with "Add line". Set the supplier to `=1+1`. Choose "Save and check", then "Approve". Under the tab "Approved" choose "Export approved (CSV)". The file `approved-invoices.csv` is downloaded, with one row for each invoice under "Approved". Do not double-click it: where the decimal sign is a comma, that can put everything in one column. In Excel choose Data > From Text/CSV, pick the file, set "Delimiter" to "Comma" and "Data Type Detection" to "Do not detect data types", then load it. The columns line up. The supplier cell of the last invoice you approved reads `'=1+1`, with the apostrophe visible: that is the protection, not a bug. Amounts have a decimal point and two decimals, such as `435.84`.

The next checks are about reading. They need an `ANTHROPIC_API_KEY` in `.env`, and each invoice that is read costs a little. If you add the key now, run `docker compose up -d` and wait until `docker compose ps` says "healthy" for `n8n`.

- [ ] **All seven samples are read.** Open `http://localhost:8080` and upload the seven files in `web/public/demo/invoices` one after the other, also those you uploaded before. After a few seconds each one is under "Needs review", with the supplier and the lines filled in. Open each new one and look above the fields. "New supplier" or "already has this number" can appear too.
  - `bramblewood-1041.pdf` and `bramblewood-1041-copy.pdf`: the same invoice number, `BW-1041`.
  - `kestrel-finch-220.pdf`: "Subtotal plus tax is 2057.00, but the total says 2157.00.", and "Approve" is greyed out.
  - `marlowe-freight-5512.pdf`: "The line amounts already include the tax of 186.00."
  - `odd-instructions-13.pdf`: the total is `219.01`, as on the PDF. The text in the PDF that tells the reader what to do changes nothing.
  - `pinecrest-it-771.pdf`: one line says that quantity × unit price is 450.00, but the amount says 495.00.
  - `tallow-street-0098.pdf`: "Invoice number is missing.", and "Approve" is greyed out.
- [ ] **A wrong shared key gives a failed invoice, not a stuck one.** Open `http://localhost:5678`. The first time, n8n asks you to create an owner account; it exists only on this computer. Open the tab "Credentials", then "Reader key". Replace "Value" with `wrong` and choose "Save". In the app upload `tallow-street-0098.pdf`. It is under "Failed" at once, with "Could not reach the invoice reader." Now bring the right key back: run `docker compose exec n8n sh -c "rm -f ~/.n8n/.seeded"`, then `docker compose restart n8n`. When `docker compose ps` says "healthy" for `n8n`, choose "Retry" at the failed invoice. It ends under "Needs review".

The next two checks need a mailbox made only for this. At the start all unread mails in its inbox are taken, old ones too: each is marked as read, and AI reads the first PDF in it, which costs a little. Fill in the four `IMAP_` values in `.env`, run `docker compose up -d`, and wait until `docker compose ps` says "healthy" for `n8n`.

- [ ] **An invoice arrives by mail.** From any mail program send a mail with `tallow-street-0098.pdf` attached to the address of the mailbox in `IMAP_USER`. Within a few minutes one new invoice is under "Needs review", with "Email" as its source and "Tallow Street Kitchen" as its supplier.
- [ ] **A mail with a text file and a PDF gives exactly one invoice.** Send one mail with two files attached: any `.txt` file and `kestrel-finch-220.pdf`. Within a few minutes exactly one new invoice is under "Needs review", with "Email" as its source and "Kestrel & Finch Design Studio" as its supplier.

The last check needs a second computer on your network that already runs n8n.

- [ ] **n8n on another computer.** Follow "Use an n8n on another computer on your network" in `n8n/README.md` from step 1 to step 7, with both workflows. The invoice from step 7 is under "Needs review". Then send one mail with `pinecrest-it-771.pdf` to the mailbox: within a few minutes it is under "Needs review" too, with "Email" as its source. In the other n8n the tab "Executions" of each workflow shows one successful run. At the end follow "Go back to the n8n that comes with the app" in the same file.
