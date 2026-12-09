# Laboratory Ledgers

A web app for keeping a school's laboratory ledgers, in the layout set by the President's Office – Regional Administration and Local Government:

| | Ledger |
|---|---|
| A | Logbook |
| B | Procurement ledger (sub-totals and totals calculated) |
| C | Apparatus, equipment and chemicals inspection ledger |
| D | Store ledger (running balance per article, one folio per article) |
| E | Loan / issuing ledger |
| F | Malfunction and broken apparatus & equipment ledger |
| G | Stock-taking ledger (produced from the store ledger) |

## What it does
- Staff accounts with roles: **Admin** (settings, laboratories, staff), **Staff** (add/edit entries), **Viewer** (view and print).
- Staff join with the school code; an admin approves them.
- Several laboratories per school, each with its own ledgers.
- Upload data from the Excel template (`assets/Laboratory-ledgers-upload-template.xlsx`).
- Print straight from the browser on A4, or download a PDF. Blank forms with any number of empty rows.
- Every change is recorded (who, what, when).
- Works offline once opened: changes wait and sync when the internet returns. Can be installed on a phone or computer.
- Backup to a file and restore.

## How it is built
- Static site: `index.html`, `app.js`, `sw.js` (offline), `manifest.webmanifest`. No build step.
- Database and sign-in: Supabase. The full schema with security rules is in `supabase/schema.sql`.
- Hosting: Vercel (any static host works).

## Supabase settings to check
Authentication → URL Configuration:
- **Site URL**: the address of the app (e.g. `https://lab-ledgers.vercel.app`)
- **Redirect URLs**: add the same address

This makes the email-confirmation and password-reset links open the app.

## Running your own copy
1. Create a Supabase project and run `supabase/schema.sql` in the SQL editor.
2. Put the project URL and anon key at the top of `app.js` (`SB_URL`, `SB_KEY`).
3. Deploy the folder to Vercel, Netlify or GitHub Pages.

## Innovista Shule (one sign-in for all school apps)

Laboratory Ledgers also opens at **https://innovista-shule.vercel.app/lab/**, where it shares one sign-in with the other Innovista Prime school apps (it already uses the same supabase-js session key). All its paths are relative so it works under `/lab/`; its offline helper stays inside its own folder and clears only its own old caches (`lab-ledgers-*`), so other apps' offline copies on the Hub are kept. Signing out there signs out of every app on the Hub. On the app's own address nothing changes.

Test: `python3 tests/hub_test.py` (9 checks in a real browser; needs Playwright and supabase-js 2.45.4 — see the top of the file).
