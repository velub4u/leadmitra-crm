# LeadMitra CRM

An offline-first lead CRM for Indian insurance agents and POSPs, built as an installable Progressive Web App (PWA).
There is no server and no account: all data is saved on your phone, in the browser's IndexedDB.

**Live app:** https://velub4u.github.io/leadmitra-crm/

## Install on Android
1. Open **https://velub4u.github.io/leadmitra-crm/** in **Google Chrome**.
2. Tap the **⋮ menu** (top right), then **Add to Home screen** or **Install app**. Chrome may also show an "Install" banner, or an "Install app" button on the Home screen of the app.
3. Tap **Install**. LeadMitra now opens from your home screen like a normal app and works offline.
4. In the app, go to **More → Settings**. Enter your name (it fills `{agent}` in WhatsApp messages) and set a 4-digit PIN.
5. **Back up every week:** More → Import / Export / Backup → *Download backup (JSON)*. Keep the file in Google Drive or email it to yourself.

On iPhone, open the link in Safari, tap Share, then **Add to Home Screen**.

## Features
- **Leads:** add, edit and delete leads. Phone numbers are checked for the +91 10-digit format and duplicates are flagged. You can record consent with its date and a DND flag. Search, filter by stage, product or source, and sort.
- **Pipeline:** stages are New → Contacted → Interested → Quote Sent → Documents → Payment Done (Won) / Lost. There is a board view with ◀ ▶ buttons (drag-and-drop on desktop) and a list view.
- **Calling:** a tap-to-call (`tel:`) button. After the call, log the outcome (Connected, No answer, Busy, Call back or Not interested), notes and the next follow-up. Each lead keeps its call history. The app warns you if the lead is on DND or gave no consent.
- **WhatsApp:** `wa.me` click-to-chat with editable templates using `{name} {product} {amount} {date} {agent}`. It comes with 6 default templates: intro, quote follow-up, document reminder, payment reminder, renewal reminder and birthday wish. Every send is logged. There is no bulk or automated sending.
- **Follow-ups:** Overdue, Today, Upcoming and Done tabs. Optional browser notifications remind you while the app is open.
- **Policies and renewals:** turn a lead into a customer and record its policies (insurer, plan, number, premium, mode, start date, renewal date, commission %). Renewals are grouped as overdue, due in 7, 30 or 60 days. Each has a WhatsApp renewal button and a "Renewed" button that rolls the date forward one premium period.
- **Commissions:** commission is worked out per policy. You get monthly totals, a received/pending toggle and a 6-month chart.
- **Dashboard:** counts by stage and by source, today's and overdue follow-ups, renewals due, birthdays, conversions this month and commission this month.
- **Import/Export:** import leads from Excel or CSV with column mapping and a preview. Name and phone are required, and duplicate and invalid rows are skipped. Export to Excel (Leads, Policies and Follow-ups sheets) or CSV. Full JSON backup and restore.
- **Settings:** agent profile, IRDAI/POSP code, a PIN lock (4 digits, stored as a salted SHA-256 hash), dark mode, demo data load and clear, and a wipe-all-data option.
- **Help & compliance:** a screen covering consent, TRAI 140-series/DLT, DND, WhatsApp opt-in and DPDP.

## Compliance notes
- Contact only people who agreed to be contacted, and record their consent.
- In India, promotional calls from a business must come from a DLT-registered 140-series number. Respect DND (NCPR).
- Send WhatsApp messages only to opted-in contacts, one at a time.
- Your data stays on the device and nothing is uploaded. This helps you follow DPDP Act principles, but protecting the phone and your backups is your job.

## Tech
Plain HTML, CSS and JavaScript with no build step. `js/core.js` holds the pure logic (unit-testable in Node), `js/db.js` wraps IndexedDB and `js/app.js` runs the UI. `sw.js` is a cache-first service worker. SheetJS (`vendor/xlsx.full.min.js`, Apache-2.0) is stored in the repo and loaded only when you import or export.

Run it locally: `python3 -m http.server 8000`, then open http://localhost:8000.

## Limitations
- Reminders pop up only while the app is open or in the background tab; there are no server push notifications.
- Data is tied to one browser on one device. Use backup and restore to move it to another device. There is no sync and no multi-user mode.
- If you forget the PIN, the only way back in is to clear the site data and restore from a backup.
- Drag-and-drop works with a mouse. On a phone, use the ◀ ▶ buttons.
