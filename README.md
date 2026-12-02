![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)
[![Electron](https://img.shields.io/badge/-Electron-47848F?logo=electron&logoColor=white)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/-React-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/-TypeScript-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Cloudflare Workers](https://img.shields.io/badge/-Cloudflare%20Workers%2024%2F7-F38020?logo=cloudflare&logoColor=white)](./cloud-tracker/README.md)

# LibreLinkUpDesktop (Enhanced Fork)

An enhanced, worldwide-ready fork of [Crazy-Marvin/LibreLinkUpDesktop](https://github.com/Crazy-Marvin/LibreLinkUpDesktop) — an open-source desktop application for viewing FreeStyle Libre blood glucose readings via [LibreLinkUp](https://librelinkup.com/), extended with **global LibreView region auto-resolution**, **configurable 4-tier alert thresholds**, **clinical Doctor PDF Reports (AGP & Scale)**, **15-language localization**, and an optional **24/7 Cloudflare Workers + D1 live cloud recorder**.

> **Upstream Credit:** Original application created by [Crazy Marvin & Contributors](https://github.com/Crazy-Marvin/LibreLinkUpDesktop) under the Apache-2.0 License.

---

## What's New in This Fork

### 1. Worldwide LibreView API Region Auto-Resolution (Fixes `NaN` / DNS Failures)
- Supports all **12 Abbott LibreView regional clusters**: `global`, `ae`, `ap`, `au`, `ca`, `de`, `eu`, `eu2`, `fr`, `jp`, `la` (Latin America), and `us`.
- Fixes the upstream bug where accounts registered in countries without a dedicated `api-<country>.libreview.io` subdomain (such as Turkey `TR`, Belgium `BE`, Netherlands `NL`, Poland `PL`, Spain `ES`, Italy `IT`, etc.) saved their ISO country code as the API server host and failed with `NaN mg/dL` / *"Unable to fetch glucose data"*.
- Automatically resolves and persists the true server region from LibreView redirect responses and JWT `region` claims, and seamlessly follows `/connections` redirects.
- Fixes the inverted trend arrow mapping in the System Tray tooltip so arrows (`↓ ↘ → ↗ ↑`) consistently match Abbott's API (`1` = Falling Quickly → `5` = Rising Quickly).

### 2. Configurable 4-Tier Glucose Alert & Color Thresholds
- Configure personalized ranges in **Settings → Alert** without being locked to the sensor's default `70–180 mg/dL`:
  - **Urgent Low** (default `54 mg/dL` / `3.0 mmol/L`)
  - **Low / Normal Min** (default `70 mg/dL` / `3.9 mmol/L`)
  - **High / Normal Max** (default `180 mg/dL` / `10.0 mmol/L` — easily adjustable, e.g. `240 mg/dL` per physician guidance)
  - **Urgent High** (default `250 mg/dL` / `13.9 mmol/L`)
- Live `mmol/L` conversion preview, strict order validation, and instant sync to Dashboard colors, Audio/Visual alerts, and the System Tray.

### 3. Clinical Doctor PDF Report (CGM Assessment & Scale Report)
- Automatically archives incoming readings and 12-hour graph history locally (`userData/glucose-history.json`).
- Generate crisp A4 vector PDF reports directly from the Dashboard report button or **Settings → Report & 24/7 Cloud**:
  - **Unbiased Time-Weighted Statistics (Voronoi):** Mixed 1-min, 5-min, and 15-min intervals never skew averages or TIR.
  - **5 Clinical KPI Cards:** Time-Weighted Mean Glucose (`mg/dL` & `mmol/L`), Estimated HbA1c (`GMI` in both `%` and IFCC `mmol/mol`, Bergenstal et al. 2018), Glycemic Variability (`%CV` with `≤36% Stable / Variable` badge & `SD`), Lowest & Highest Readings with timestamps, and Sensor Data Coverage `%`.
  - **Time in Range (TIR) + ATTD/ADA Clinical Reference:** 5-band patient target distribution (percentage + hours/min per day) alongside the international ATTD/ADA clinical consensus reference (`<54`, `<70`, `70–180`, `181–250`, `>250 mg/dL` / `<3.0`, `<3.9`, `3.9–10.0`, `10.1–13.9`, `>13.9 mmol/L`).
  - **Quick Clinical Pattern Summary:** Night (`00–06`) vs. Day (`06–24`) comparison, highest & lowest time-of-day windows, nocturnal/daytime hypoglycemia count, and hyperglycemia duration summary.
  - **24-Hour Ambulatory Glucose Profile (AGP):** Collision-free vector SVG with target range shading, `180 mg/dL` clinical reference line, 10th–90th outer band, 25th–75th IQR band, 50th percentile median curve, and graceful single-day fallback.
  - **Daily 24-Hour Mini Curves:** Clean 2-column grid of recent daily glucose curves highlighting out-of-range excursions.
  - **Daily Time-of-Day Scale Table:** 7 daily slots (`Night`, `Morning/Fasting`, `Mid-AM`, `Lunch`, `Mid-PM`, `Evening`, `Bedtime`), daily average, min/max, `% in range`, repeating multi-page print headers, plus a bold **`PERIOD AVERAGE`** summary row.
  - **Out-of-Range & Critical Alert Events:** Grouped episodes with `Night/Day` label, duration, extreme value, and a printable **Clinician Notes** box.
  - **Worldwide Ready:** Fully translated across **10 complete clinical report languages** (`en`, `tr`, `de`, `es`, `fr`, `it`, `pt`, `ru`, `ja`, `ar` RTL), `mg/dL` & `mmol/L`, and any IANA timezone (DST-exact).

### 4. Optional 24/7 Cloud Recorder & Live Web Monitor (`cloud-tracker/`)
- Because the LibreLinkUp API only retains the last 12 hours of graph data, the included [`cloud-tracker/`](./cloud-tracker) Cloudflare Workers + D1 project records readings **every 5 minutes 24/7** even while your PC is turned off (runs completely within Cloudflare's Free Tier — 90-day report renders in ~6.5 ms CPU).
- **Live Real-Time Web Card:** Displays the current glucose reading, trend arrow, delta (`+/- mg/dL` or `mmol/L`), status pill, sensor delay warning, live browser tab title, and **60-second automatic refresh** via `/api/live` without reloading the page.
- **Interactive Web Report:** Auto-detects language (`Accept-Language`) and local timezone on first visit; switch period (`7 / 14 / 30 / 90 days`), language (`en`, `tr`, `de`, `es`, `fr`, `it`, `pt`, `ru`, `ja`, `ar` RTL), unit (`mg/dL` / `mmol/L`), and custom thresholds, save defaults to D1, or print/save as A4 PDF from any phone or computer.
- **Desktop Integration:** Connect your Worker URL and `REPORT_SECRET` in **Settings → Report & 24/7 Cloud** to merge 24/7 cloud history with your local desktop PDF reports.
- See [`cloud-tracker/README.md`](./cloud-tracker/README.md) (English) or [`cloud-tracker/README_TR.md`](./cloud-tracker/README_TR.md) (Türkçe) for the 5-minute setup guide.

### 5. Full Worldwide Localization (15 Languages)
- Added **Turkish (`tr`)** and enabled **Arabic (`ar`, with RTL report layout)** alongside all existing languages: Bosnian, Czech, English, French, German, Greek, Italian, Norwegian, Russian, Sinhala, Spanish, Swedish, and Tamil.
- Every UI view, validation message, report section, and PDF save dialog uses i18n keys with clean English fallback.

---

## Security & Privacy Highlights
- **No telemetry or third-party tracking:** Credentials go directly to Abbott's LibreView API (or your own self-hosted Cloudflare Worker).
- **Hardened PDF Renderer:** Desktop PDF generation runs in an isolated offscreen `BrowserWindow` (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `javascript: false`) with sanitized filenames and size bounds.
- **HTTPS Enforcement:** Desktop cloud sync rejects non-HTTPS worker URLs (except `localhost` for development) before sending bearer credentials.
- **Hardened Cloud Worker:** Fail-closed `REPORT_SECRET` enforcement (`503` if unset), SHA-256 constant-time secret comparison, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, strict HTML/JSON XSS escaping, and minimal unauthenticated `/api/health` (`{ ok: true }`) that never exposes health counts, timestamps, or errors.

---

## Setup & Usage

### Getting LibreLinkUp Follower Credentials
1. On the sensor wearer's smartphone, open the **FreeStyle Libre** app → **Connected Apps** → **LibreLinkUp** → **Manage** → **Add Connection**.
2. Create or invite a **LibreLinkUp follower account** and accept the invitation inside the official **LibreLinkUp** mobile app.
3. Launch **LibreLinkUpDesktop**, select **Global** (auto-detect) or your regional server, and log in with your **follower** email and password.

### Building Desktop From Source
```bash
npm install --legacy-peer-deps
npm run build
```

To package installers via `electron-builder`:
```bash
npm run package
```

### Deploying the Optional 24/7 Cloud Tracker
```bash
cd cloud-tracker
npm install
npx wrangler login
npx wrangler d1 create libre-tracker-db
# Paste database_id into wrangler.toml, then:
npx wrangler d1 execute libre-tracker-db --remote --file=schema.sql
npx wrangler secret put LIBRE_EMAIL
npx wrangler secret put LIBRE_PASSWORD
npx wrangler secret put LIBRE_REGION
npx wrangler secret put REPORT_SECRET
npm run deploy
```

---

## Screenshots

| Login | Main Screen | Settings |
| --- | --- | --- |
| ![LibreLinkUpDesktop Login Screen](https://github.com/user-attachments/assets/95ee1407-acfa-40bf-bc11-9babc1e2243c) | ![LibreLinkUpDesktop Main Screen](https://github.com/user-attachments/assets/4cc57b56-a282-4341-87ec-436569056b92) | ![LibreLinkUpDesktop Settings Screen](https://github.com/user-attachments/assets/88dd4fec-7e78-4af0-ba1a-b13c56c1aef2) |

---

## Medical Disclaimer
This software is an unofficial community tool for informational tracking and statistical visualization of LibreLinkUp data. It is **not** a medical device. Always verify readings with your official FreeStyle Libre app or blood glucose meter, and consult a qualified healthcare professional before making any diagnosis or therapy changes.

## License
[Apache License 2.0](./LICENSE)
