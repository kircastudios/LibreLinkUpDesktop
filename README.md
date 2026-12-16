<div align="center">

<img src="./assets/logo.png" alt="LibreLinkUpDesktop" width="84" />

# LibreLinkUp Desktop

**Real-time lightweight floating CGM monitor for Windows/macOS/Linux with worldwide LibreView routing, gaming-safe focus-free alerts, clinical doctor PDF reports, guided setup, and optional 24/7 Cloudflare cloud recording.**

[![Latest Release](https://img.shields.io/github/v/release/kircastudios/LibreLinkUpDesktop?style=flat-square&color=2563eb)](https://github.com/kircastudios/LibreLinkUpDesktop/releases/latest)
[![License](https://img.shields.io/badge/license-Apache--2.0-16a34a?style=flat-square)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-34-47848F?style=flat-square&logo=electron&logoColor=white)](https://www.electronjs.org/)
[![Cloudflare Workers](https://img.shields.io/badge/Cloudflare%20Workers-24%2F7%20Free%20Tier-F38020?style=flat-square&logo=cloudflare&logoColor=white)](./cloud-tracker/README.md)

[Download Windows Setup (`v0.3.2.1`)](https://github.com/kircastudios/LibreLinkUpDesktop/releases/latest) · [Sample Doctor PDF Report](./docs/examples/sample-doctor-report.pdf) · [24/7 Cloud Guide (EN)](./cloud-tracker/README.md) · [7/24 Bulut Rehberi (TR)](./cloud-tracker/README_TR.md)

</div>

---

## Original vs. This Fork

Enhanced fork of [`Crazy-Marvin/LibreLinkUpDesktop`](https://github.com/Crazy-Marvin/LibreLinkUpDesktop) built for global reliability, doctor-ready reporting, and effortless setup.

| Capability | Original (`Crazy-Marvin`) | This Fork (`kircastudios`) |
| --- | --- | --- |
| **LibreView Global Routing** | Country code passed directly as host (causes `NaN` / fetch errors in `TR`, `BE`, `NL`, `PL`, `ES`, etc.) | Supports all **12 Abbott clusters** (`global`, `ae`, `ap`, `au`, `ca`, `de`, `eu`, `eu2`, `fr`, `jp`, `la`, `us`) with automatic JWT & redirect resolution |
| **First-Run Onboarding** | Opens straight to raw login form | **4-step guided wizard** (Language & Unit → LibreLinkUp Account → 24/7 Cloud choice → Windows Startup) |
| **24/7 Cloud Recording & Web Portal** | None (stops recording when closed) | Built-in **1-click Cloudflare Workers + D1 Wizard** (no coding, free tier every 5 min), **default Dark Mode** with Light/Dark toggle (clean white PDF print), **phase-aligned fast live sync**, plus **per-day delete**, **clean incomplete days**, and **reset all data** |
| **Data Gap Transparency** | None | Explicit warnings in UI & generated PDF footer whenever 24/7 cloud recording is off |
| **Doctor PDF Reports** | Not available | Clinical **A4 vector PDF** & live web report: Voronoi TIR, GMI (`%` & `mmol/mol`), `%CV`/`SD`, 24h AGP, daily curves & 7-slot scale table |
| **Report Language Sync** | N/A | Automatically matches your chosen app language across **10 report languages** (`en`, `tr`, `de`, `es`, `fr`, `it`, `pt`, `ru`, `ja`, `ar` RTL) |
| **Alert Thresholds, Shake & Sound** | Fixed sensor range (`70–180`), plays sound on every excursion, steals focus from active apps/games | **4 custom thresholds** + **critical-only sound** + **DPI-safe window shake** + **zero focus stealing** (`showInactive` — never interrupts fullscreen games) |
| **Signal Loss & Sensor Warmup** | Stays frozen on stale readings; no warmup or signal-loss handling | Configurable **5–60 min Signal Loss alert** (default `15 min`), clean **blank screen** on signal loss/no sensor, and **1-hour sensor warmup countdown** *(experimental — awaiting live sensor field test)* |
| **Floating Overlay & Controls** | Legacy windowed mode + exit-to-window button only | Streamlined **Floating Overlay** (default) & **Transparent Overlay** (hidden from taskbar/Alt+Tab by default with live toggle) with live **Pin (Always on Top)**, **1-click Live Cloud Report** shortcut (shown automatically when cloud is linked), and **Settings** — dead-center alignment, full-area dragging & **phase-aligned fast live polling** |
| **Performance, RAM & Task Manager** | ~105 MB across 5 processes, frequent disk writes, long description string in Task Manager | Clean **`LibreLinkUp Desktop`** process name, **~41% lower RAM (~61 MB)** via lazy code-splitting & dynamic i18n, and minimal disk I/O (30-min batched history flush, disabled HTTP/shader caches & API cookie churn) |
| **System Tray & Arrows** | Tray value only | Color-coded lightweight native tray (no hidden renderer window) + fixed Abbott trend arrows (`1=↓` … `5=↑`) |
| **Windows Startup** | Manual launch | Native **Launch on Windows startup** toggle (`Settings → General` & Onboarding) |
| **Localization** | Community locales | **15 complete desktop languages** (added Turkish `tr`, enabled Arabic `ar` RTL, completed all partial locales) |

---

## Quick Start

### 1. Install on Windows
1. Download **`LibreLinkUpDesktop-0.3.2.1-x64-setup.exe`** from the [**Latest Release**](https://github.com/kircastudios/LibreLinkUpDesktop/releases/latest).
2. Run the installer (if Windows SmartScreen prompts for an open-source unsigned build, click **More info → Run anyway**).
3. Follow the welcome wizard to select your language, sign in with your **LibreLinkUp follower** account, and optionally enable **24/7 Cloudflare Cloud**.

> **Need LibreLinkUp follower credentials?** In the sensor wearer's FreeStyle Libre mobile app go to **Connected Apps → LibreLinkUp → Manage → Add Connection**, then accept the invite in the LibreLinkUp mobile app before signing in here.

### 2. Optional 24/7 Cloud Setup (No Coding Required)
- **Built-in Wizard (Recommended):** Open **Settings → 24/7 Cloud** (or Step 3 of the Welcome Wizard) and follow the in-app **Easy Setup Wizard**. It creates your D1 database, deploys the Tracker Worker, configures encrypted secrets, and schedules 5-minute syncs automatically inside your own free Cloudflare account.
- **Manual CLI Setup:** Prefer `wrangler` CLI? Follow [`cloud-tracker/README.md`](./cloud-tracker/README.md) or [`cloud-tracker/README_TR.md`](./cloud-tracker/README_TR.md).

### 3. Build From Source
```bash
npm install --legacy-peer-deps
npm run build
npm run package
```

---

## Security & Privacy
- **Zero Telemetry:** Credentials go strictly between your machine (or your own Cloudflare Worker) and Abbott's LibreView API.
- **No Stored Setup Tokens:** Cloudflare API Tokens used by the wizard are kept in memory for setup only and never written to disk.
- **Hardened PDF & IPC:** Sandbox-isolated PDF rendering (`nodeIntegration: false`, `javascript: false`), strict IPC route allowlists, and HTTPS enforcement.
- **Hardened Cloud Worker:** Constant-time SHA-256 `REPORT_SECRET` auth, CSP headers, XSS escaping, and minimal `/api/health`.

---

## Screenshots & Sample Report

> **Clinical Report Preview:** [Open the 2-page Sample Doctor PDF Report (`sample-doctor-report.pdf`)](./docs/examples/sample-doctor-report.pdf)

| Live Dashboard | Doctor PDF Report |
| --- | --- |
| ![Live Dashboard](./docs/examples/01-dashboard.png) | ![Doctor PDF Report Settings](./docs/examples/09-settings-report.png) |

| 4-Tier Alerts, Signal Loss & Window Shake | Built-in Cloudflare 24/7 Cloud Wizard |
| --- | --- |
| ![Alert Settings](./docs/examples/08-settings-alert.png) | ![Cloudflare Setup Wizard](./docs/examples/05-onboarding-cloudflare-wizard.png) |

<details>
<summary>More Screenshots — Onboarding Wizard &amp; Settings</summary>

| Welcome &amp; Language | LibreLinkUp Account |
| --- | --- |
| ![Onboarding Language](./docs/examples/02-onboarding-language.png) | ![Onboarding Account](./docs/examples/03-onboarding-account.png) |

| 24/7 Cloud Connection &amp; Data Gap Notice | Setup Complete &amp; Startup |
| --- | --- |
| ![Onboarding Cloud](./docs/examples/04-onboarding-cloud-connect.png) | ![Onboarding Finish](./docs/examples/06-onboarding-finish.png) |

| General &amp; Windows Startup | 24/7 Cloud Status |
| --- | --- |
| ![General Settings](./docs/examples/07-settings-general.png) | ![24/7 Cloud Settings](./docs/examples/10-settings-cloud.png) |

</details>

---

## Medical Disclaimer
Unofficial community tool for informational CGM tracking and statistical visualization. It is **not** a medical device. Always confirm treatment decisions with your official FreeStyle Libre app, blood glucose meter, and healthcare professional.

## Credits & License
- **Original Project:** Created by [Crazy Marvin & Contributors](https://github.com/Crazy-Marvin/LibreLinkUpDesktop) (especially Yuran Fernando)
- **Fork Maintainer:** [kircastudios](https://github.com/kircastudios/LibreLinkUpDesktop)
- **License:** [Apache License 2.0](./LICENSE)

---

### Keywords & Related Topics
<sub>
FreeStyle Libre desktop app · LibreLinkUp Desktop Windows · LibreLinkUp PC monitor · FreeStyle Libre 2 desktop overlay · FreeStyle Libre 3 Windows widget · CGM desktop monitor · blood sugar floating overlay · always on top glucose widget · gaming safe CGM overlay · no focus steal glucose alerts · LibreView API worldwide fix · LibreLinkUp Turkey EU cluster fix · clinical AGP PDF report · Time in Range TIR GMI doctor report · Cloudflare Workers 24/7 CGM tracker · FreeStyle Libre signal loss alert · FreeStyle Libre sensor warmup countdown · low RAM Electron CGM app · Type 1 diabetes PC tracker · kan şekeri masaüstü uygulaması · FreeStyle Libre bilgisayar takip · LibreLinkUp Türkçe · oyun oynarken şeker takibi · doktor için PDF şeker raporu · 7/24 bulut glikoz kaydı
</sub>
