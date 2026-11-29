# Data reference — Shambert's Lab site

This app is read-only against the shared "Fantasy Football" Supabase project (`tdtchffawcmkvgrccjza`). It does not write to Supabase — all writes come from the `in-season` Python pipeline (see `in-season/docs/DATA.md` for the pipeline side of this schema, scraper details, and raw table definitions). This file covers what the **site** reads and the business logic it applies on top.

## Tables/views read

| Table/view | Used by | Notes |
|---|---|---|
| `in_season_rankings_latest` | Rankings — Weekly tab, and current-week detection | `DISTINCT ON` view, still contains one row per (week, source, scoring, player) — filter by `week` explicitly, don't assume "latest" means one row per player. Draft Sharks publishes all 18 weeks at once; Boone/Smythe only publish the current week — current week is detected as the max week Boone/Smythe have data for. |
| `in_season_ros_rankings_latest` | Rankings — ROS tab | One row per (source, scoring, player) at the latest pull. `ds_value` is Draft Sharks' blended ROS trade value; `ceiling_proj` is their ROS ceiling/upside. |
| `in_season_ros_rankings` (raw, not `_latest`) | `useRosHistory.ts` (Rankings ROS Δ, Movers & Fallers) | Queried directly (not the `_latest` view), full history, paginated. `movers.ts` picks current/baseline snapshots from it. |
| `in_season_trade_values_latest` | Trade Values page, and Rankings ROS tab (Boone only) | 5 live sources as of 2026-09-17: `boone`, `cbs`, `fantasypros`, `rsj`, `usatoday`. **Draft Sharks trade values are not in this table** — Draft Sharks' ROS numbers live in `in_season_ros_rankings` instead, under a different shape. |
| `in_season_trade_values` (raw) | `useRosHistory.ts` | Same raw-vs-latest distinction as ROS rankings, filtered to `source = 'boone'`. Sources scrape per position and sometimes rerun one position, so pulls do NOT always share one `pulled_at` across positions — snapshots must be chosen per position (`splitSnapshots`), never as one global timestamp. |

## Boone trade-value column semantics

`in_season_trade_values` stores two generic columns (`value_col1`/`value_col2`) whose meaning depends on `position`:

- **RB/WR/TE**: `value_col1_label = 'HALF'`, `value_col2_label = 'PPR'` — pick based on the page's scoring toggle.
- **QB**: `value_col1_label = '1QB'`, `value_col2_label = '2QB'` — **always use `value_col1` (1QB) regardless of the scoring toggle**. Confirmed with Jared: 1QB is the correct equivalent for both Half-PPR and PPR at the QB position, so the PPR/Half-PPR toggle has no effect on QB rows by design, not by omission.

This mapping lives in `booneRosValueFor()` in `src/lib/useBlendedRos.ts` (shared by every ROS page) — if Boone's data ever adds a genuine QB PPR split, that function is where the special-casing goes.

## Trade Analyzer per-source table (`src/lib/tradeAnalyzer.ts` → `compareBySource`)

The Verdict's per-source rows are each side's **raw summed value in that source's own scale** — scales differ wildly (RSJ is in the thousands, CBS/USA Today in the tens), so only Side A vs. Side B *within* a row is meaningful, never across rows. Sources come from the data, not a hardcoded list: `ds` (`dsValue`) and `boone` (`booneValue`) come off `BlendedRosRow`; every other source is pulled from `in_season_trade_values_latest` via `buildExtraSourceValues`, which **excludes `boone` (already on the row) and `draftsharks`** (its trade value *is* the ROS `ds_value` — including it would double-count DS). Per-scoring column picking reuses `valueForScoring`, so RSJ (PPR-only) yields no value under Half-PPR and its row disappears. A player with no value in a source leaves that side's total understated; the UI shows `(valued/size)` next to it rather than treating the gap as 0.

## ROS blended value algorithm (`src/lib/blend.ts` → `blendRosValues`)

1. For the selected scoring format, build two maps keyed on `canonical_name` (already resolved server-side by the pipeline's `player_identity.py` for every source — the site never re-derives name matching).
2. Fit Boone's value onto Draft Sharks' scale via `robustLinearFit`/`applyScale` (`src/lib/regression.ts`, reused unchanged from the old CSV-era weekly blend engine) using players present in both sources.
3. Blend 50/50 for players present in both sources; use the single available value unblended for players present in only one.
4. `blendRosValues` also exposes `booneScaled` (Boone on the DS scale) on each row — Expert Disagreement and Player Comparison use it for gaps, since raw Boone vs DS values aren't comparable.
5. Rank the result **across all positions together**, descending — confirmed with Jared that the ROS tab's "Overall rank" is a single cross-position ranking, not per-position (the position filter narrows visible rows without renumbering them).

**Known caveat:** the scale fit is one global line across all positions. QBs show large systematic Boone-vs-DS gaps in Expert Disagreement (e.g. Josh Allen, Dak Prescott all "DS higher"), which is probably a QB-specific scale difference (Boone's QB column is 1QB) rather than real disagreement — unverified. A per-position fit for QBs is the likely fix.

## Snapshot / baseline logic (`src/lib/movers.ts`)

Movers & Fallers, Rankings' ROS Δ, Player Comparison's trend and Expert Disagreement's direction view all compare a current snapshot to a baseline via `splitSnapshots`:

- Snapshots are chosen **per position**: current = a position's newest `pulled_at`; baseline = its newest pull at least `TIMEFRAME_MIN_GAP_MS` older (1 hour for "latest", 7 days for "week"). Positions can therefore have baselines of different ages — the UI prints the baseline dates (`describeBaseline`) so this is visible.
- A metric that needs both sources (blended, `booneScaled`) has no baseline unless BOTH sources have one; the page shows "not enough history" rather than mixing a blended current with a single-source baseline.
- Players are matched across snapshots by `identityKey(canonicalName, position)`.

## Weekly aggregate rank algorithm (`src/lib/blend.ts` → `aggregateWeeklyRanks`/`weightedAverageRank`)

Weighted average of each source's **position-rank** (not raw value — weekly data has no shared value scale across sources), using `src/lib/consensusWeights.ts`:

```
default: { draftsharks: 0.50, boone: 0.30, smythe: 0.20 }
QB:      { draftsharks: 0.40, boone: 0.40, smythe: 0.20 }
```

These are the same weights already tuned in `Draft/config/settings.yaml`'s `consensus.weights` (note the spelling difference: that file's yaml key is `smyth`, this pipeline's `source` column value is `smythe` — mapped explicitly, not automatically). If a source is missing a rank for a player, its weight is redistributed proportionally across the sources that do have one, rather than silently under-weighting the total. Result is ranked **within each position** (unlike the ROS tab's cross-position rank) ascending — lower weighted score is better.

## Expert evaluation tables (`src/lib/expertEval.ts`, Expert Accuracy page)

Separate schema from everything above — written by the Python pipeline's
`expert_eval` module (shadow-mode weighting evidence), read-only here, filtered
by `scoring` + `config_version` (`EVAL_CONFIG_VERSION`) on every query:

| Table | Shape | Notes |
|---|---|---|
| `expert_eval_scores` | one row per (season, week, source, position, tier, metric) | `metric` is one of `edge_regret`/`rw_edge`/`pair_acc`/`coverage`/`top_unavailable`/etc.; `position='ALL'`/`tier='ALL'` rows are the pooled numbers most of the page uses, per-position/per-tier rows feed the position-edge heatmap and tier-accuracy table. |
| `expert_eval_weights` | one row per (season, week, weight_set, source) | `weight_set` is `'six'` or `'three'` (3-expert blend); `weight` is the shadow blend share for the *next* week, `skill_mean`/`skill_sd`/`p_better` are the shrunk-toward-field skill estimate behind it. Queried with `position='ALL', tier='ALL'` — no per-position weights exist yet. |
| `expert_eval_backtests` | one row per promotion-candidate run | `summary.comparisons` keyed `"<strategy>_vs_static3"` / `"_vs_equal6"` holds the `BacktestComparison` (mean/lo/hi/p_improve/gate) the Bottom Line card and backtest table read; only the latest `run_id LIKE 'promo-%'` row is fetched. |

All three tables can exceed Supabase's 1000-row cap over a full season, so every
query goes through `fetchAllRows` (same pattern as the ROS/trade-value tables
above). `expertsIn()` in `expertEval.ts` is the one place that orders/dedupes
sources for display — it's also where a 7th expert would need to be added if
the pipeline ever adds one.

**Chart components** (`src/components/ChartKit.tsx`): `EXPERT_COLORS` is a
fixed 6-slot categorical palette (validated colorblind-safe against the site's
dark card surface), assigned by expert key, never by rank/value. `LineChart`'s
legend doubles as a click-to-isolate filter; `SmallMultiples` renders the same
series as one-per-panel sparklines on a shared y-scale. `ExpertAccuracy.tsx`'s
`HistoryChart` wraps both behind a "Lines/Compare" toggle plus a collapsible
raw-table fallback.

## Known gaps

- `in_season_ros_rankings` only has two pulls of history as of 2026-09-18 (both the same day, values identical), so Draft Sharks has no week-old baseline: every "Since last week" view involving DS (blended, DS, disagreement direction) shows "not enough history" until a week of pulls accumulates, and Expert Disagreement's direction view currently reads as "Boone moved, DS flat".
- Draft Sharks' `strength_of_schedule` is a percentage string like `"-1.6%"` and it's undocumented whether positive means an easier or harder schedule, so Player Comparison shows it as context and never highlights it as best/worst.
- No "Matchup rating" data source exists yet (only opponent name) — Weekly tab intentionally omits it rather than faking a value.
