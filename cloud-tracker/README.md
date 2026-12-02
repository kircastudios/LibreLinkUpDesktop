# LibreLinkUp 24/7 Cloud Tracker & Live Clinical Report (Cloudflare Workers + D1)

A lightweight, privacy-first **Cloudflare Workers + D1** companion service that records FreeStyle Libre / LibreLinkUp glucose readings **every 5 minutes 24/7** — even when your PC is turned off — and serves a real-time live monitor plus a printable **Clinical CGM / AGP Doctor PDF Report**.

- **Free Tier Friendly:** ~288 cron invocations/day (Cloudflare Workers Free Tier allows 100,000/day and 5 GB D1 storage).
- **Worldwide API Support:** Works with all LibreView regions (`global`, `eu`, `eu2`, `us`, `de`, `fr`, `ca`, `ap`, `au`, `jp`, `ae`, `la`) with automatic redirect & JWT region resolution.
- **Multi-Language, Multi-Unit, Any Timezone:** 100% translated across **10 clinical report languages** (`en`, `tr`, `de`, `es`, `fr`, `it`, `pt`, `ru`, `ja`, `ar` RTL), `mg/dL` & `mmol/L`, IFCC `mmol/mol` GMI, ATTD/ADA reference bands, automatic first-visit language/timezone detection, and any IANA timezone (DST-exact).
- **Security Hardened:** Fail-closed `REPORT_SECRET` authentication with SHA-256 constant-time comparison, strict `Content-Security-Policy`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, encrypted Cloudflare Secrets for credentials, and zero unauthenticated health-data exposure.

*(Türkçe kurulum rehberi için: [README_TR.md](./README_TR.md))*

---

## Setup Guide (~5 Minutes)

### Prerequisites
- A free [Cloudflare](https://dash.cloudflare.com/sign-up) account (no credit card required for Workers + D1 Free Tier).
- Node.js 20+ (22.12+ recommended for Wrangler v4) installed locally.

### 1. Install dependencies & log in to Cloudflare
```bash
cd cloud-tracker
npm install
npx wrangler login
```

### 2. Create a D1 database
```bash
npx wrangler d1 create libre-tracker-db
```
Copy the printed `database_id` UUID into `wrangler.toml`, replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.

### 3. Initialize database tables
```bash
npx wrangler d1 execute libre-tracker-db --remote --file=schema.sql
```

### 4. Configure encrypted secrets
Credentials are stored encrypted in Cloudflare Secrets — never in source code.
```bash
npx wrangler secret put LIBRE_EMAIL
npx wrangler secret put LIBRE_PASSWORD
npx wrangler secret put LIBRE_REGION
npx wrangler secret put REPORT_SECRET
```
- `LIBRE_EMAIL`: Your **LibreLinkUp follower** account email
- `LIBRE_PASSWORD`: Your LibreLinkUp follower password
- `LIBRE_REGION`: `global` (auto-detects your region automatically) or a specific region (`eu`, `eu2`, `us`, `de`, `fr`, `ca`, `ap`, `au`, `jp`, `ae`, `la`)
- `REPORT_SECRET`: Strong access key protecting your web dashboard & API

Optional secrets / vars:
- `PATIENT_NAME`: Default patient display name on reports
- `DEFAULT_LANG`: `en`, `tr`, `de`, `es`, `fr`, `it`, `pt`, `ru`, `ja`, or `ar`
- `DEFAULT_UNIT`: `mg/dL` or `mmol/L`
- `TIMEZONE`: IANA timezone (e.g. `Europe/Istanbul`, `America/New_York`, `Europe/Berlin`, `Asia/Tokyo`)
- `LIBRE_VERSION`: Override emulated LibreLinkUp client version (default `4.16.0`)

### 5. Deploy
```bash
npm run deploy
```

---

## Usage

### Live Web Monitor & Doctor PDF Report
Open your deployed Worker URL in any browser (phone, tablet, or desktop):
```text
https://librelinkup-cloud-tracker.<your-subdomain>.workers.dev/?key=YOUR_REPORT_SECRET
```
- The top **Live Glucose Card** updates automatically every **60 seconds** via `/api/live` without reloading the page.
- Select **Period** (`7 / 14 / 30 / 90 days`), **Language**, **Unit** (`mg/dL` / `mmol/L`), and custom **Alert Thresholds**, then click **Save Defaults** to persist them in D1.
- Click **Print / Save PDF** to export a clean, A4-paginated clinical report for your doctor.

### Connect to LibreLinkUpDesktop
1. Open **Settings → Report & 24/7 Cloud** in LibreLinkUpDesktop.
2. Enter your Worker `https://...workers.dev` URL and `REPORT_SECRET`.
3. Click **Test Connection & Sync Cloud History**, then generate a native PDF directly from the desktop app.
