# HGU-3 advisor v177

The Console displays information only. No record generated here can be issued to the DCS. A scenario is a calculation for review. Changes in plant conditions can explain an apparent improvement. The system gives no savings credit for a pattern match.

## Reading a shift

- Raw readings at 950 °C trigger a repeat check. At 970 °C they count as limit events. The API 530 design reference stays at 970 °C for 100,000 h with C = 20. The 60 peep holes represent 240 tubes. A point reading cannot resolve individual tubes. Life usage is non-cash, in h life / op. h.
- A is the next-shift reference forecast. Its error is compared with persistence and the median of the latest three scheduled slots. B is conditional on the entire simulated pattern. C is retrospective, using subsequent observations. Y is the next measured survey exactly eight hours later. B and C cannot be used as unconditional forecasts.
- The spatial response is pooled. Independent burner gains cannot be identified from these survey maps. The 90% band uses prior absolute peak errors. The scenario screen uses at least twice the reference RMS error. This does not establish a validated scenario confidence interval.
- Watch the weekly completeness counts, error, coverage, missed limit events, and exact matches in Model health. Engineering review requires four healthy weeks, historical and prospective skill, and independent plant validation. There is no automatic promotion.

## Data and permissions

The current engine runs in a browser. Auto-sync re-reads the current ledger and appends missing surveys using a timestamp precondition. A what-if calculation is transient. Under Console → Admin Settings (PIN), Recalculate Past Shifts inserts separate revision chunks and a manifest after all chunks succeed. Original rows remain intact. Older releases lack these protections.

The SQL migration in `supabase/migrations/20261215_guard_advisor_ledger.sql` is separate from the Azure deployment. Verify the existing Uniformance project, current JSONB schema, policies and triggers before applying it. It requires an existing ledger row and rejects stale revisions and mutations of existing rows. Confirm access for conditional updates and insert-only revision and evidence keys under the actual relay role. It does not add grants or change authentication. A client PIN alone cannot provide database authorization.

The advisor cannot retire a DCS writer, confirm FIC-3009 units, validate PSA analyses, calibrate O₂, confirm instrument events or validate pyrometer procedures. These require plant evidence. Pressure for the reaction calculation is assumed at 22 kg/cm²g. Historical hourly bins provide context only. No verified savings should be inferred from replay, unreviewed entries or incomplete intervals.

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
