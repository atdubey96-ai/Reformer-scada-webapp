# HGU-3 Reformer SCADA — Architecture & Live Audit

> Generated in Phase 1 (read-only audit of `main` and Supabase `lawrglgxkrfibajixfkp`).

---

## 1. UI Tabs, `?ui=classic`, and Mobile (`<=900px`)
Single-page app at `webapp/index.html` (~47,589 lines). Tabs are switched via `switchTab(tab)` (`webapp/index.html:35207`):

| # | Tab ID | Button ID | Classic Label | Desktop UI2 Label | Panel ID |
|---|--------|-----------|---------------|-------------------|----------|
| 1 | `cuboidstack` | `#btab-cuboidstack` | Shift Dashboard | Dashboard (default) | `#tab-cuboidstack` |
| 2 | `burner` | `#btab-burner` | Enter Burner State | Burners | `#tab-burner` |
| 3 | `cleaning` | `#btab-cleaning` | Enter Burner Cleaning | Cleaning | `#tab-cleaning` |
| 4 | `tempdata` | `#btab-tempdata` | Enter TST DATA | TST Data | `#tab-tempdata` |
| 5 | `reformerdash` | `#btab-reformerdash` | Reformer Heat Duty | Performance | `#tab-reformerdash` |
| 6 | `jobsreformer` | `#btab-jobsreformer` | Enter Reformer Jobs | Jobs | `#tab-jobsreformer` |
| 7 | `alarms` | `#btab-alarms` | Alarms (`#btab-alarm-count`) | Alarms | `#tab-alarms` |

- **Retired panel:** `#tab-heatmap` (`hidden data-retired-tab="heatmap"`).
- **`?ui=classic`:** `<script id="ui2-shell-js-20261203">` (`webapp/index.html:47407`) exits early when `/[?&]ui=classic\b/.test(location.search)`, omitting `body.ui2` so the classic bottom-bar layout renders.
- **Phone layout (`<=900px`):** `webapp/mobile-v2.css` + `webapp/mobile-v2.js` (`MOBILE_QUERY = "(max-width: 900px)"`). Hides desktop chrome when `body[data-mobile-v2="1"]` is active and renders `#mobile-v2-root` (6 views: `home`, `walls`, `cleaning`, `trends`, `logs`, `alarms`). Must remain unchanged.

---

## 2. Service Worker & Caching
- **Active SW:** `webapp/sw.js` — `CACHE_NAME = "scada-burner-v96"`.
  - Cache-first for `/vendor/*`; `cache: "no-store"` for HTML navigations (never cached); network-first with cache fallback for scripts/styles/images/fonts (excluding `/api/*`).
  - Registered at `webapp/index.html:43197-43244` as `./sw.js?v=...` with `{ scope: "./", updateViaCache: "none" }`. Unregisters legacy root `/` SW.
- **Legacy root SW:** `sw.js` (`CACHE_NAME = "scada-burner-v30"`) — unused because `staticwebapp.config.json` redirects `/` and `/index.html` → `/webapp/`.
- **Rule:** Bump `CACHE_NAME` in `webapp/sw.js` on every UI/JS change.

---

## 3. TST Surveys & Burner Snapshots (Storage, Format, Stamping, Pairing)

### Supabase Storage (`scada_reports`)
- **Table:** `scada_reports` (`id`, `file_name`, `data_base64`, `uploaded_by`, `created_at`).
- **Canonical workbook row:** `file_name = "Burner_SCADA_Report.xlsx"`, `data_base64` = base64-encoded SheetJS `.xlsx` workbook.
- **Device login rows:** `SCADA-DEVICE-LOGIN-*.json` rows also live in `scada_reports` (9 rows as of 9 Dec 2026 — do not delete).
- **Read/Write flow:** Browser calls `/api/scada/report/latest` (GET latest `Burner_SCADA_Report.xlsx` ordered by `created_at.desc`) and `/api/scada/report` (POST/PUT with insert → upsert `on_conflict=file_name` → patch fallback). Same-origin `/api/sb/rest/v1/<table>` relays direct REST reads/writes to Supabase when the office proxy blocks `*.supabase.co`.

### Workbook Sheets (`exportToExcel`, `webapp/index.html:31533-31713`)
1. `Burner Data` — 360 rows (`Wall`, `Row`, `Burner`, `Value`, `Opening (%)`) for walls `A..D` × rows `R1..R6` (`R1` = bottom) × burners `B1..B15`. States: `B` (Both: NG/naphtha + off-gas), `N` (NG/naphtha only; one shared burner), `O` (Off Gas), `C` (Cold/None); Opening `0..100` step `25` (`C` → `0`).
2. `Cleaning Wall A`, `Cleaning Wall B`, `Cleaning Wall C`, `Cleaning Wall D`, `Cleaning History`, `Tip Damage Log`.
3. `Temp Data` — **all TST surveys** (1 row per survey):
   - Cols 0–1: `Date/Time` (`YYYY-MM-DDTHH:MM`, local IST, no TZ suffix), `Shift` (`Morning` | `Evening` | `Night`).
   - Cols 2–17: 16 scalar process values (`TD_PROCESS_FIELD_BINDINGS`):
     `HGU Load (%)`, `Feed Flow Mixing Point`, `AB Side COT (degC)`, `CD Side COT (degC)`, `Flue Gas (degC)`, `Excess O2 (%Vol)`, `Pre-ref Min (degC)`, `Methane Slip (%Vol)`, `PSA-1 Off Gas`, `PSA-2 Off Gas`, `Naphtha Fuel (kg/h)`, `PSA-1 Off Gas Tip Pressure`, `Natural Gas Tip Pressure`, `NG Fuel Flow (Nm3/h)`, `Pre reformer Inlet (degC)`, `Pre-reformer Outlet (degC)`.
   - Cols 18–77 (60 cols): `AB Bot PH1..PH15`, `CD Bot PH1..PH15`, `AB Top PH1..PH15`, `CD Top PH1..PH15`.
   - Cols 78–79: `Burner Snapshot JSON` (`{A,B,C,D}` 6×15 state arrays), `Burner Opening Snapshot JSON` (`{A,B,C,D}` 6×15 opening arrays).
4. `Reformer Settings` — NCVs and gas compositions (`Section`, `Group`, `Key`, `Value`, `Updated At`, `Updated By`).

### `localStorage` Format (`tempDataEntries`, `burnerData`, `burnerOpeningData`)
- `tempDataEntries`: JSON array (newest first via `unshift()`). Each item:
  ```json
  {
    "dt": "2026-12-01T06:00",
    "shift": "Morning",
    "hguLoad": "", "feedFlowMixingPoint": "", "abCot": "", "cdCot": "",
    "flueGas": "", "excessO2": "6.1", "preRefMin": "", "methaneSlip": "",
    "psa1Og": "", "psa2Og": "", "naphthaFuel": "", "psa1TipP": "",
    "ngTipP": "", "naphthaTipP": "", "tag2411": "", "ngFuelTemp": "",
    "peepHoles": {
      "ab-bot": ["...15 values..."],
      "cd-bot": ["...15 values..."],
      "ab-top": ["...15 values..."],
      "cd-top": ["...15 values..."]
    },
    "burnerSnapshot": { "A": [[...]], "B": [[...]], "C": [[...]], "D": [[...]] },
    "openingSnapshot": { "A": [[...]], "B": [[...]], "C": [[...]], "D": [[...]] }
  }
  ```
  - **Legacy key caveat:** `naphthaTipP` stores **NG Fuel Flow** (`GJA.2041fic6311.pv`, Nm³/h); `ngFuelTemp` stores **Pre-reformer Outlet** (`GJA.2041ti2412.pv`, °C).
- **Peephole → Burner Grid Mapping:** Confirmed `R1` = bottom, `R6` = top.
  - `ab-bot` → Walls A/B lower rows (`R1–R3`, center `R1–R2`); `ab-top` → Walls A/B upper rows (`R4–R6`).
  - `cd-bot` → Walls C/D lower rows (`R1–R3`); `cd-top` → Walls C/D upper rows (`R4–R6`).
  - Peepholes `PH1..PH15` align horizontally with burners `B1..B15`.
- **O2%:** TST `excessO2` defaults to `GJA.2041ai2401.pv`; Reformer Heat Duty overrides with `localStorage.refdashManualO2` (default `6.1%` lab O2).
- **Advisor Pairing:** Each TST survey embeds its own `burnerSnapshot` + `openingSnapshot`. The Advisor pairs TST `i` with `entry[i].burnerSnapshot` and checks operator compliance against `entry[i+1].burnerSnapshot`.

---

## 4. Shift Start Times
- Canonical shift order (`SAVED_TEMP_TREND_SHIFT_ORDER`): `["Morning", "Evening", "Night"]`.
- Canonical IST start times (8-hour shifts, matching `demo-tst.json` and `kv:aura*` keys):
  - **Morning:** `06:00` (`+05:30`)
  - **Evening:** `14:00` (`+05:30`)
  - **Night:** `22:00` (`+05:30`)
- UI currently requires manual shift selection (`#td-shift`) and defaults `#td-datetime` to current local time.

---

## 5. Demo Seed Status & `app_settings` Keys
- **Auto-seed IIFE already removed:** Commit `60e602a` (3 Dec 2026) removed the `auraDemoSeed` / `VER = "demo-20261128a"` / `kv:auraDemoExport` replay IIFE from `webapp/mobile-v2.js`.
- **Remaining demo artifacts to clean in Phase 3:**
  - Static file `webapp/demo/demo-tst.json` (`version: "demo-20261127o"`, 23 entries, unused by code).
  - Supabase `app_settings`: `kv:auraDemoExport` (1 row, 23 entries), `kv:auraLedgerV1:2026-11-20T06:00..2026-11-27T14:00` (23 rows), `kv:auraPredV1:2026-11-20T06:00..2026-11-27T14:00` (23 rows).
  - Browser `localStorage`: clients that visited before 3 Dec 2026 may still hold `auraDemoSeed`, `tempDataEntries` demo rows, and `auraLedgerV1`/`auraPredV1`/`auraPlanLogV1`/`auraTicksV1` — Phase 3 Step 2 will add a one-time cleanup guard and bump `webapp/sw.js`.
- **Shared KV Sync (`webapp/index.html:158-202`):** Monkey-patches `Storage.prototype` to sync `auraLedgerV1`, `auraPredV1`, `auraTicksV1` (per-subkey `kv:<name>:<sub>`) and `auraPlanLogV1`, `auraPricesV1` (whole object `kv:<name>`) to `app_settings`. `tube_life_inputs` syncs separately without the `kv:` prefix.
- **Opt-in DCS Demo Mode:** `?plant_source=demo` / `localStorage.scadaPlantSourceMode` prefixes tags with `DEMO__` (default is `"live"`).

---

## 6. DCS Tags Read by the Site
All tags use full Uniformance format `GJA.2041*.pv` (lowercase after `GJA.`):

| `tag_id` | Role in App | Unit | Transform / Notes |
|----------|-------------|------|-------------------|
| `GJA.2041fic2405.pv` | Feed Flow Mixing Point / HGU Load | `KG/HR` | Load % = `val / 26636 * 100` (Naphtha) or `val / 24485 * 100` (NG) when `|val| > 500` |
| `GJA.2041ti2503b.pv` | AB Side COT | `DEGC` | Legacy fallback: `GJA.2041ti2501.pv` |
| `GJA.2041ti2503c.pv` | CD Side COT | `DEGC` | Legacy fallback: `GJA.2041ti2502.pv` |
| `GJA.2041ti2408.pv` | Flue Gas Outlet Temp | `DEGC` | Limit 1110 °C (live value ~961 °C) |
| `GJA.2041ai2401.pv` | Excess O2 (analyzer) | `V/V %` | Reads high (~8.7%); Heat Duty overrides with `6.1%` lab O2 |
| `GJA.2041ai2901.pv` | Methane Slip (CH4) | `V/V %` | Live ~3.26% |
| `GJA.2041fic2904.pv` | PSA-1 Off Gas / Steam proxy | `NM3/HR` | |
| `GJA.2041fic3009.pv` | PSA-2 Off Gas | `KG/HR` | |
| `GJA.2041fi6301.pv` | Naphtha Fuel Flow | `KG/HR` | **Actual = `value - 500`** (`TD_NAPHTHA_FLOW_OFFSET = 500`) |
| `GJA.2041pi2501a.pv` | PSA-1 Off Gas Tip Pressure | `KG/CM2-G` | Limit `<= 1.0` |
| `GJA.2041pi2504a.pv` | Natural Gas Tip Pressure | `KG/CM2-G` | |
| `GJA.2041pi2507a.pv` | Naphtha Tip Pressure | `KG/CM2-G` | Read by Advisor `TAGS` |
| `GJA.2041fic6311.pv` | NG Fuel Flow | `NM3/HR` | Stored in `tempDataEntries` under legacy key `naphthaTipP` |
| `GJA.2041tic2411.pv` | Pre-reformer Inlet Temp | `DEGC` | |
| `GJA.2041ti2412.pv` | Pre-reformer Outlet / Bed Temp | `DEGC` | Limit `>= 485 °C`; stored under legacy key `ngFuelTemp` |

---

## 7. Deploy Flow & API/Relay Architecture
- **Primary Deploy (`.github/workflows/azure-static-web-apps.yml`):**
  1. Triggers on `push` to `main` (or `workflow_dispatch`).
  2. Minifies `webapp/index.html` (`scripts/minify-webapp-source.cjs`) and validates inline scripts (`scripts/validate-inline-scripts.cjs`).
  3. Stages `_site/` (`webapp/` + root PWA/PDF/config assets + redirect `index.html`) and copies `api/` → `azure/api/vercel-api/`.
  4. Uploads `_site` + `azure/api` to Azure Static Web Apps (`https://blue-field-095a0c410.8.azurestaticapps.net/webapp/`).
- **Azure Functions Bridge (`azure/api/src/index.js`):** Adapts all 10 routes (`admin-login`, `scada/*`, `sb/rest/v1/{table}`, `sb/rest/v1/rpc/{fn}`) onto `@azure/functions` v4 (`node:20`).
- **Vercel Standby (`.github/workflows/vercel-production-deploy.yml`):** `workflow_dispatch` only — never deploy.
- **Cloudflare Worker (`scada-relay/worker.js`):** Cron `*/15 * * * *` snapshots `plant_data` into `SCADA_LIVE_PLANT_HISTORY.json` in `scada_reports`, plus OCR proxy via Azure Doc Intelligence. Known 401 bug is due to `PLANT_SUPABASE_ANON_KEY` mismatch in Cloudflare secrets.

---

## 8. Supabase Live Audit (Read-Only, 9 Dec 2026)

| Table | Row Count | Date Range / Key Summary | Demo / Notes |
|-------|-----------|--------------------------|--------------|
| `plant_data` | **36** | 14 active `GJA.*` tags synced `2026-12-09T16:58Z`; 5 older `GJA.*` tags; 14 `DEMO__GJA.*` rows (`2026-08-11`); 3 misc (`__excel_heartbeat__`, `atlastrade_state`, `TEST`) | Active PC1 live feed running |
| `plant_data_history` | **48,459+** | `2026-11-18T18:30Z` → `2026-12-09T17:02Z` | **Demo block:** `2026-11-18T18:30Z` – `2026-11-27T17:50Z` = **20,688 rows** (exact 2,304/day = 16 tags × 144/day, tagged `source='PC1'`). **Gap:** 28 Nov – 2 Dec = 0 rows. **Real live PC1:** 3 Dec – 9 Dec = **~27,785 rows** (KEEP!) |
| `scada_reports` | **10** | `2026-11-27` – `2026-12-05` | 9 `SCADA-DEVICE-LOGIN-*.json` rows (keep); 1 `Burner_SCADA_Report.xlsx` (`id=123`, `2026-11-27T16:29Z`) containing 360 burner rows + **0** `Temp Data` rows (header only) + 33 `Reformer Settings` rows |
| `app_settings` | **50** | `2026-11-27` – `2026-12-03` | **Demo (47 rows):** `kv:auraDemoExport` (1), `kv:auraLedgerV1:2026-11-20..27` (23), `kv:auraPredV1:2026-11-20..27` (23). **Keep (3 rows):** `tube_life_inputs`, `scada_auth_backup_20261203`, `scada_otp_backup_20261203` |
| `dcs_configs` | **1** | — | Keep |
| `h2_balance` | **0** | — | H2 app — do not touch |
| `h2_material_balance` | **31,905** | — | H2 app — do not touch |

---

## 9. Mismatches & Findings vs. CONTEXT
1. **Pre-reformer bed tag ID:** CONTEXT says `pre-reformer bed ≥485 °C (TI-2408)`, but in both `plant_data` and `webapp/index.html`, **`GJA.2041ti2412.pv`** is Pre-reformer Outlet/Bed (~491.9 °C, `BED_MIN = 485°C`) and **`GJA.2041ti2408.pv`** is Flue Gas Outlet (~960.9 °C, limit 1110 °C).
2. **`plant_data_history` demo rows have `source = 'PC1'`:** Demo rows (18 Nov 18:30Z – 27 Nov 17:50Z, 20,688 rows) were inserted with `source = 'PC1'`, not `source = 'demo'`. They are cleanly separated from real live PC1 data (3 Dec – 9 Dec) by the 5-day gap (28 Nov – 2 Dec has 0 rows), so deleting `recorded_at < '2026-12-01T00:00:00Z'` removes ONLY the demo block and preserves all live Dec 3–9 PC1 data.
3. **Demo seed already disabled in code:** Commit `60e602a` already removed the `auraDemoSeed` / `demo-20261128a` auto-seed from `webapp/mobile-v2.js`; only `webapp/demo/demo-tst.json` and Supabase `app_settings` (`kv:aura*`) remain, plus cached browser `localStorage` on returning devices.
4. **`scada_reports` currently has 0 TST rows:** `Burner_SCADA_Report.xlsx` (`id=123`) has an empty `Temp Data` sheet (header only); the 23 demo surveys live in `app_settings` key `kv:auraDemoExport`.
5. **Tube Life Usage hardcoded start date:** `webapp/mobile-v2.js:2725` hardcodes `START = "2026-11-19T00:00:00+05:30"` and `LIM = 970` (instead of reading `tube_life_inputs`), whereas CONTEXT states TST limit `950 °C` and `tube_life_inputs` in Supabase has `tmtLimit: 950, serviceStart: "2026-11-19"`.
6. **Legacy `tempDataEntries` property names:** `naphthaTipP` holds NG Fuel Flow (`GJA.2041fic6311.pv`) and `ngFuelTemp` holds Pre-reformer Outlet (`GJA.2041ti2412.pv`).
