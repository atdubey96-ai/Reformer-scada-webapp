# HGU-3 Reformer SCADA / Burner Management — AGENTS.md

## STACK
- **Repo:** `atdubey96-ai/Reformer-scada-webapp`, default branch `main`. Work via branches + PRs to `main` only.
- **Live (primary):** Azure Static Web Apps `https://blue-field-095a0c410.8.azurestaticapps.net/webapp/` — auto-deploys from `main` (`.github/workflows/azure-static-web-apps.yml`; `azure/api` runs the `/api` handlers copied from `api/`).
- **Vercel:** Project `reformer-scada-webapp` is **PAUSED / manual-only** (`workflow_dispatch`). Never deploy it. Never recreate `reformer-scada-webapp-iota`, team `HGU-3`, or deleted Supabase projects (`mozuuowwdfyqqvpiyetk`, `xqkbrlcdbgykmatzwvct`, `mkivulhsnkgbkljshebe`).
- **DB:** Supabase `lawrglgxkrfibajixfkp` ("Uniformance").
  - Tables: `plant_data` (current values), `plant_data_history` (`tag_id`, `label`, `unit`, `value`, `recorded_at`, `source`, `synced_at`, `pushed_at`), `scada_reports` (TST/burner report files, base64 xlsx + device login json), `scada_auth`, `app_settings` (advisor keys `kv:aura*`, `tube_life_inputs`), `dcs_configs`, `h2_balance`, `h2_material_balance` (H2 app — **don't touch**).
- **Proxy / Relays:** Office proxy blocks `*.supabase.co` → browser and Excel use the `/api/sb` relay (server adds key). Cloudflare workers: `scada-relay`, `ocr-proxy`, `gpt-4vision`.
- **Known bug:** `scada-relay` cron returns 401 on `plant_data` every 15 min (`PLANT_SUPABASE_ANON_KEY` mismatch in Cloudflare Worker env).

## APP
- **Live source of truth:** Single-page `webapp/index.html` + service worker `webapp/sw.js` (bump cache version on every change; root `sw.js` is legacy). Prototype files under `design/` (if any) are not live code.
- **Tabs:** Dashboard, TST, Burners, Cleaning, Performance, Jobs, Alarms. `?ui=classic` = old layout. Phone layout (`<=900px`, `webapp/mobile-v2.css` + `webapp/mobile-v2.js`) must stay unchanged.
- **Login:** Operators = any emp ID + one shared password; admin ID `15112019` separate (`/api/admin-login`). Never print or change passwords.
- **Advisor:** "Advanced Process Control Advisor" (AURA → Furnace Optimiser → Burner steps), runs every 15 min: burner moves, savings ledger, tube life (API 530 LMP, in-service 19 Nov 2026).

## PLANT RULES
- **Limits:** TST 950 °C (hard), COT 900 °C, flue gas outlet 1110 °C.
- **Priority:** TST → tube life → pre-reformer bed ≥485 °C (note: `TI-2412` is pre-reformer outlet in `plant_data`, while `TI-2408` is flue gas outlet — verify before changing) → CH4 slip → fuel → efficiency → uniformity.
- **Tags:** COT `Ti-2503B` (AB) / `Ti-2503C` (CD); CH4 slip `AI-2901`; naphtha fuel `FI-6301` kg/h (actual = value − 500); NG fuel `FIC-6311`; feed `FIC-2405`. Lab O2 6.1% (`AI-2401` reads high).
- **Burner geometry & control:** Lower burner rows = process outlet (COT); upper rows = inlet/flue exit (bed temp). Row 1 = bottom. One common fuel controller AB+CD; COT held by hand. Off gas always full, tip pressure ≤1.0 (no flaring).
- **HGU load:** `feed ÷ 24485` (NG) or `÷ 26636` (naphtha).
- **Economics:** Naphtha ₹45,562/MT, NG ₹38,927/MT. Retube ₹18 L/tube, 240 tubes.

## RULES
- One repo, one host (Azure), one DB (`lawrglgxkrfibajixfkp`). No duplicate projects. Delete temp branches/files after merge.
- **REAL data:** Never invent values, never delete without backup, ask user if unsure. Don't change auth/infra without asking.
- After any deploy to `main`, advise hard refresh (`Ctrl+F5` / `Cmd+Shift+R`) if old UI is cached.
