# HGU-3 advisor v178

The Console displays information only. No record generated here can be issued to the DCS. A scenario is a calculation for review. Changes in plant conditions can explain an apparent improvement. The system gives no savings credit for a pattern match.

## Reading a shift

- Raw readings at 950 °C trigger a repeat check. At 970 °C they count as limit events. The API 530 design reference stays at 970 °C for 100,000 h with C = 20. The 60 peep holes represent 240 tubes. A point reading cannot resolve individual tubes. Life usage is non-cash, in h life / op. h.
- A is the next-shift reference forecast. Its error is compared with persistence and the median of the latest three scheduled slots. B is conditional on the entire simulated pattern. C is retrospective, using subsequent observations. Y is the next measured survey exactly eight hours later. B and C cannot be used as unconditional forecasts.
- The spatial response is pooled. Independent burner gains cannot be identified from these survey maps. The 90% band uses prior absolute peak errors. The scenario screen uses at least twice the reference RMS error. This does not establish a validated scenario confidence interval.
- Watch the weekly completeness counts, error, coverage, missed limit events, and exact matches in Model health. Engineering review requires four healthy weeks, historical and prospective skill, and independent plant validation. There is no automatic promotion.

- A plan can change up to 12 burners, in two steps of 6 with a TST check between them. A plan is held if step 1 alone would raise peak TST.
- The forecast margin holds a plan only if it raises predicted peak TST, raises COT or cuts air. A plan that keeps or lowers the peak needs to stay below 970 °C.
- Heat can move between AB and CD. The search uses the calculated COT effect, keeps the COT gap within 12 °C (or the present gap), and includes the effect on TST.
- Heat moved to the lower rows may raise average COT. The record then shows the fuel cut that would hold COT, as a range. This is trial information. It never enters the fuel target or the cash totals until a plant trial proves it.
- Operators enter a measured dry O2 with its sample time under Energy Balance, Calculated O2. It is stored in `plant_data_history` as tag `GJA.EXCESS_O2_LAB.pv`. A shift uses the latest sample taken in the 2 h before it. A second entry for the same sample time replaces the first. The air target then starts from the measured value: the fuel O2 demand is adjusted so the air balance agrees with the sample. Calculated O2 alone never gives an air cut.
- COT rises and air cuts are sized to keep the full forecast margin below 970 °C. Without a margin there is no COT rise and no air cut.
- The cost of a COT change is taken at the same H2 make. It covers process gas heating and the methane no longer in the off-gas. It has no separate reforming heat, because the feed saved removes about the same heat, and no H2 credit in the off-gas. The burner-to-COT response keeps its own calibration.

## Data and permissions

The Scheduled advisor workflow checks the central workbook at 06:02, 06:10 and 06:16 IST, then at the same offsets after 14:00 and 22:00. It also checks hourly at minute 43 IST for late submissions. GitHub can delay jobs. The last completed check is visible in Model health. An overdue indicator appears after two hours. If delayed, run Scheduled advisor from the main branch. A repeated run skips saved shifts. Each execution appends up to six missing surveys, newest first. It writes no process setpoints.

The server adapter and offline replay share the same calculation modules. The workbook parser validates the worksheet layout and rejects ambiguous times. The runner uses the existing Azure relay and does not print plant data, upload fixtures or keep the report as a build artifact. The database and relay still use the existing anonymous policies. A browser PIN does not authenticate writes at the database. Neither the writer label nor a timestamp alone proves identity.

The two SQL migrations are independent of the Azure release. The ledger guard prevents stale writes, changes to saved rows, and mutations of evidence or revisions. The receipt trigger assigns a database timestamp and screens out late records. The immutable trial event sets the next 06:00, 14:00 or 22:00 IST slot as the start. The job updates a separate monitor record. Admin recalculation adds a revision manifest and chunks. A what-if remains transient.

## Four-week assessment

The first 84 scheduled forecasts need 85 survey times including the final outcome. The receipt and calculation must fall within 20 minutes of each scheduled origin. The scorecard counts each origin once and pairs it only with an outcome exactly eight hours later. Each week needs at least 20 healthy origins and 20 scored pairs. The 10% improvement, interval, event and process checks remain in force. A missed event has an upper bound below 970 °C. An unassessed event has no bound. Neither permits release. A missing report earns no credit. No automatic promotion is possible.

## Measurements for the plant team

- Record the actual map, all 60 pyrometer readings, calibrated emissivity and repeat checks at 950 °C and above. Save each shift promptly. Supply the measured bed minimum separately from the TI-2412 outlet temperature.
- Send a single consistent history source with original timestamps, at least two samples spanning 15 minutes in the preceding 20 minutes and no more than 15 minutes of inter-tag skew. Include PI-2501A, FI-2301, FIC-2402, TI-2302, TIC-2308, the fuel and feed flows, PSA streams, both COT channels, TI-2408, TI-2412 and AI-2901. Sync times alone cannot establish measurement freshness.
- Confirm FIC-3009 at the instrument against its kg/h label and save the unit. Provide dated PSA-1, PSA-2 and NG analyses with all species, NCV and normal conditions. Check radiant-exit O₂ with the approved reference method across 2–3 shifts. Reconcile AI-2901 for 4–8 October, both COT channels around 27 October, and the PI-2504A tag label. Reaction pressure remains an assumption of 22 kg/cm²g.

## Balance worksheet

Use Balance for a single steady interval ending at the selected shift. Process scope covers feed and steam through PSA, product, net water, off-gas and every side stream. Use total product gas with a measured elemental assay. Specify whether PSA-2 crosses the process boundary. Include condensate, vapour, purge and any other external streams exactly once. Positive flow magnitudes use kg/h, with direction selected separately. Steam and net water are pure H₂O. Non-CHON mass is grouped as other. Composition is fixed in each fit. Gas prefills assume 22.414 Nm³ per kmol and require a complete supported composition. Unsupported species require a separately verified elemental basis.

Furnace scope uses NCV from both PSA streams and paid fuel. Enter independent radiant duty, net convection recovery, stack and other loss estimates in Gcal/h. Avoid double-counting air preheat. Do not derive the measured output by subtracting assumed losses from the same fuel duty. The economic efficiency stays fixed at 88%.

Enter each standard uncertainty in the same units as its measurement. An absent stream needs zero flow and zero uncertainty. The solver projects onto independent mass and heat constraints in units of measurement uncertainty. It reports measured gaps, fitted rates, normalized corrections and a 95% chi-square consistency test under independent normal errors. Negative flows, inconsistent constraints or corrections above three standard deviations require review. The fit is diagnostic and cannot prove calibration or cash savings. Admin may attach the original readings, source and result as immutable shift evidence. No fitted value replaces the source.

## Reproducible checks

Use JavaScriptCore on the source and minified HTML. Set JSC to a JavaScriptCore executable if the macOS helper is unavailable. The PostgreSQL test uses @electric-sql/pglite. The UI test requires Playwright and Chromium. Keep plant fixtures and replay output outside Git.

```sh
node scripts/check-advisor-jsc.cjs
node scripts/minify-webapp-source.cjs webapp/index.html /tmp/hgu-min.html
node scripts/check-advisor-jsc.cjs /tmp/hgu-min.html
node --test scripts/test-advisor.cjs
node scripts/test-ledger-guard.cjs
node scripts/replay-advisor.cjs "$PRIVATE_FIXTURES"
node scripts/test-advisor-ui.cjs "$PRIVATE_FIXTURES" /tmp/hgu-min.html
```

The private fixture directory uses JSON files named tt (ordered survey worksheet rows), d0 onward (raw historical pages), rpc (completed hourly bins), settings, kv and clean. The UI test uses the September–December validation snapshot. Production requests are blocked. The replay tests scenario reconstruction with the actual application modules and checks the heat-based and cash arithmetic. Legacy records lack the full inputs needed for bitwise reproduction. The hosted PR workflow runs synthetic tests only unless private fixtures are explicitly supplied on a suitable runner.
