// src/lib/freshness.ts
//
// Two distinct staleness failure modes show up across the site's Supabase
// "_latest" views and the raw-history "current pull" selection:
//
// 1. A "_latest" view (one row per player at THAT PLAYER'S OWN latest pull)
//    keeps serving a player's row from an older pull forever once a
//    source's newest pull stops including them -- e.g. ruled out/injured
//    and dropped from that week's rankings, but their last-ranked row
//    lingers with no signal it's stale. dropStaleStragglers fixes this by
//    keeping only rows at each source's own most recent pulled_at.
// 2. A whole source can simply not have run yet for the current week (e.g.
//    Boone's trade values still say "week 2" on a Tuesday that's now week
//    3) -- its rows are entirely real, just a week behind. onlyWeek filters
//    these out so an old week's values don't get silently blended in or
//    displayed as if they were current.

/** Keeps one row per group: the one with the newest pulled_at. Used to dedupe
 * a raw-table fetch down to the same shape a Supabase "_latest" DISTINCT ON
 * view would have returned, when the view itself is too slow to query
 * directly (see useWeeklyRows -- Draft Sharks snapshots every future week on
 * every pull, so "week 13" alone can mean dozens of pulls going back to week
 * 1, long before 13 was the current week). */
export function latestPerGroup<T extends { pulled_at: string }>(
  rows: T[],
  groupKey: (row: T) => string,
): T[] {
  const latest = new Map<string, T>()
  rows.forEach(r => {
    const key = groupKey(r)
    const cur = latest.get(key)
    if (!cur || r.pulled_at > cur.pulled_at) latest.set(key, r)
  })
  return Array.from(latest.values())
}

/** Keeps only each group's rows from its own most recent pulled_at. Groups by
 * source unless `groupKey` says otherwise -- sources that publish each
 * position on a different day (Boone's trade-value charts) need
 * source+position, or the earlier-published positions look like stragglers
 * the moment a later one is pulled and vanish. */
export function dropStaleStragglers<T extends { source: string; pulled_at: string }>(
  rows: T[],
  groupKey: (row: T) => string = r => r.source,
): T[] {
  const maxByGroup = new Map<string, string>()
  rows.forEach(r => {
    const key = groupKey(r)
    const cur = maxByGroup.get(key)
    if (!cur || r.pulled_at > cur) maxByGroup.set(key, r.pulled_at)
  })
  return rows.filter(r => r.pulled_at === maxByGroup.get(groupKey(r)))
}

/** Group key for trade-value rows: source + position. */
export const bySourceAndPosition = (r: { source: string; position: string }): string =>
  `${r.source}|${r.position}`

/** Filters rows to the given week using a caller-supplied accessor (`week`
 * for weekly/trade-value rows, `as_of_week` for ROS rankings) -- a no-op
 * while the current week hasn't resolved yet. */
export function onlyWeek<T>(rows: T[], week: number | null, weekOf: (row: T) => number): T[] {
  if (week == null) return rows
  return rows.filter(r => weekOf(r) === week)
}

/** Source names present in `all` but missing from `current` -- e.g. every
 * source with a row for some week but none for the current one. Discovered
 * from the data itself rather than a hardcoded source list, so a new
 * source or one that starts/stops publishing weekly is picked up
 * automatically. */
export function staleSources<T extends { source: string }>(all: T[], current: T[]): string[] {
  const has = new Set(current.map(r => r.source))
  const stale = new Set<string>()
  all.forEach(r => { if (!has.has(r.source)) stale.add(r.source) })
  return Array.from(stale).sort()
}
