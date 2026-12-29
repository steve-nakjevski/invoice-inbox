# Manual checks

Run these once, at the end.

Port 8080 already in use? Set `WEB_PORT` in `.env` to another number and use that port in the addresses below.

- [ ] **Start the app.** In the repository folder run `docker compose up -d --build`, then open `http://localhost:8080`. The sign-in page appears.
- [ ] **Sign in with the demo password from `.env`.** On `http://localhost:8080/sign-in` enter the email from `DEMO_USER_EMAIL` and the password from `DEMO_USER_PASSWORD`. The invoice list opens.
- [ ] **Reloading keeps you signed in.** While signed in, reload the page. The invoice list stays.
- [ ] **A wrong password shows a message.** Sign out, then on `http://localhost:8080/sign-in` enter the same email and a wrong password. You stay on the page and see "Email or password is not right."

The next checks use the sample invoices in `web/public/demo/invoices`. An invoice that could not be read ends under the tab "Failed": choose "Type it in" there and copy the values from the PDF next to the fields.

- [ ] **Upload by click.** On the invoice list click "choose a file" and pick `bramblewood-1041.pdf`. A message says that the invoice was received, and the invoice shows up in the list, under "Needs review" or "Failed".
- [ ] **Upload by drag.** Drag `bramblewood-1041-copy.pdf` from a folder onto the box "Drop a PDF here or choose a file". The same happens.
- [ ] **A file that is not a PDF is refused.** Drag any picture or text file onto the same box. You see "Only PDF files can be uploaded." and no invoice is added.
- [ ] **The tabs of the list.** Click "Needs review", "Processing", "Failed", "Approved" and "Rejected" one after the other. Each tab shows as many invoices as the number next to its name, or "Nothing here yet." While "Approved" shows 0, the button "Export approved (CSV)" there is greyed out.
- [ ] **Approving is blocked while a field is missing.** Open `bramblewood-1041.pdf`. If it could not be read, choose "Type it in" and fill in every field except the invoice number; otherwise clear the invoice number. Choose "Save and check". Above the fields you see "Invoice number is missing.", and "Approve" is greyed out and does nothing.
- [ ] **The review screen in a wide window.** Keep that invoice open in a window at least 1200 pixels wide. The PDF is on the left and the fields are on the right. Click into every field of every line: each one takes the cursor, and no line disappears.
- [ ] **The review screen in a narrow window.** Make the window as narrow as a phone. The fields are below each other, with "Open PDF in new tab" above them, and "Reject", "Save and check" and "Approve" stay at the bottom. Nothing has to be scrolled sideways. Click into every field of a line again.
- [ ] **Approve an invoice.** Enter the invoice number `BW-1041`, choose "Save and check", then "Approve". You are back in the list, and the invoice is under "Approved".
- [ ] **A copy of an approved invoice asks a second time.** Open `bramblewood-1041-copy.pdf`, choose "Approve". If the values are missing, first fill in the same ones as before and choose "Save and check". You are asked "Approve a duplicate?". "Cancel" changes nothing. Choose "Approve" again, then "Approve anyway": now it is under "Approved" too.
- [ ] **An invoice whose line prices include tax can be approved.** Upload `marlowe-freight-5512.pdf`, and open it. If the values are missing, fill them in, leave "Subtotal" empty as on the PDF, and choose "Save and check". Above the fields you see "The line amounts already include the tax of 186.00.", and "Approve" works.
- [ ] **Reject an invoice.** Upload `pinecrest-it-771.pdf` and open it. If it could not be read, choose "Type it in". Choose "Reject", then "Reject" again in the question. The invoice is under "Rejected", and when you open it, nothing in it can be changed.
- [ ] **Reject an invoice that could not be read.** Upload `kestrel-finch-220.pdf`. If it ends under "Failed", open it there by its name and choose "Reject" twice, without "Type it in". It is under "Rejected". If it was read, skip this check.
- [ ] **The narrow list with a screen reader.** With the window as narrow as a phone, open the tab "Approved" and go through the table cell by cell with a screen reader, for example NVDA with Ctrl+Alt+arrow keys. It names the column of each value: "Supplier", "Invoice number", "Date", "Total".
- [ ] **Download the CSV and open it in a spreadsheet.** Upload `bramblewood-1041.pdf` once more, open it, fill in the values if they are missing, and set the supplier to `=1+1`. Choose "Save and check", then "Approve". Under the tab "Approved" choose "Export approved (CSV)". The file `approved-invoices.csv` is downloaded, with one row for each invoice under "Approved". Do not double-click it: where the decimal sign is a comma, that can put everything in one column. In Excel choose Data > From Text/CSV, pick the file, set "Delimiter" to "Comma" and "Data Type Detection" to "Do not detect data types", then load it. The columns line up. The supplier cell of the last invoice you approved reads `'=1+1`, with the apostrophe visible: that is the protection, not a bug. Amounts have a decimal point and two decimals, such as `435.84`.
