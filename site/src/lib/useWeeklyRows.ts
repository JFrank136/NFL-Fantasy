// src/lib/useWeeklyRows.ts
//
// Shared "current week's aggregated weekly rankings" fetch. Extracted from
// Rankings' weekly tab so Start/Sit and Add/Drop reuse the exact same fetch,
// grouping and aggregation instead of re-deriving it per page.

import { useEffect, useState } from 'react'
import { supabase, fetchAllRows, type RankingLatestRow } from './supabase'
import { aggregateWeeklyRanks, identityKey, normalizePosition, rescaleDraftSharksRanks, type AggregatedWeeklyRow } from './blend'
import { dropStaleStragglers, latestPerGroup } from './freshness'

// Draft Sharks publishes every future week's rankings on every pull (see
// pull_week.py), so "week 13" has a pulled_at going back to whenever week 13
// was still weeks away -- 74,000+ rows and counting by week 13, almost all
// of them obsolete snapshots. in_season_rankings_latest's DISTINCT ON still
// has to scan every one of those to find the newest, which is what was
// timing out. A recency floor skips straight to the pulls that matter; it's
// generous relative to the ~daily pull schedule so a missed day or two never
// excludes a source's genuine latest pull.
const RECENT_PULL_DAYS = 10
import { useCurrentWeek } from './useCurrentWeek'
import type { Scoring } from './useBlendedRos'

export { useCurrentWeek }

export interface WeeklyRowsResult {
  rows: AggregatedWeeklyRow[]
  week: number | null
  loading: boolean
  error: string | null
  freshest: string | null
}

export function useWeeklyRows(scoring: Scoring): WeeklyRowsResult {
  const { week, error: weekError, resolved } = useCurrentWeek()
  const [rows, setRows] = useState<AggregatedWeeklyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [freshest, setFreshest] = useState<string | null>(null)

  useEffect(() => {
    if (week == null) {
      // Only stop loading once the week query has actually finished --
      // otherwise an empty rankings table leaves the page spinning forever.
      if (weekError) setError(weekError)
      else if (resolved) setError('No weekly rankings found yet.')
      if (weekError || resolved) setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)

    // One week across all sources is ~1400 rows (DS alone includes DL/K/DST),
    // over PostgREST's 1000-row cap -- paginate or later players (e.g. a QB's
    // DS row) silently drop out. Querying the raw table (not the "_latest"
    // view -- see RECENT_PULL_DAYS above) with a pulled_at floor and deduping
    // client-side keeps this page fast.
    const recentCutoff = new Date(Date.now() - RECENT_PULL_DAYS * 24 * 60 * 60 * 1000).toISOString()
    fetchAllRows<RankingLatestRow>((from, to) =>
      supabase
        .from('in_season_rankings')
        .select('*')
        .eq('scoring', scoring)
        .eq('week', week)
        // Harmon/Pianowski/Winks are pulled for archival only -- keep them
        // out of this view until they're wired into the blend.
        .in('source', ['draftsharks', 'boone', 'smythe'])
        .gte('pulled_at', recentCutoff)
        // Ordering by `id` alone let Postgres gamble on a cheaper-looking
        // pkey scan that sometimes had to walk 400k+ rows before finding a
        // match (reproduced the "statement timeout" error) -- `pulled_at
        // desc, id` matches in_season_rankings_week_filter_idx exactly, so
        // there's no scan path left that looks like a shortcut.
        .order('pulled_at', { ascending: false })
        .order('id')
        .range(from, to),
    )
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) { setError(error.message); setLoading(false); return }

        // One row per (source, player): the raw table can hold several
        // recent pulls per player (one per day the pull ran), unlike
        // "_latest" views which already serve just the newest.
        const latest = latestPerGroup(data, r => `${r.source}|${r.canonical_name}`)
        // Drop stragglers left behind from an earlier pull: a player a
        // source has since removed from its rankings (e.g. ruled out with
        // an injury) keeps showing that stale row forever otherwise -- seen
        // live with Draft Sharks still listing Jayden Daniels/Caleb
        // Williams a day after DS itself dropped them from week 3.
        const rankingRows = dropStaleStragglers(latest)
        const byPlayer = new Map<string, RankingLatestRow[]>()
        rankingRows.forEach(r => {
          const key = identityKey(r.canonical_name, r.position)
          const list = byPlayer.get(key) ?? []
          list.push(r)
          byPlayer.set(key, list)
        })

        const players = Array.from(byPlayer.values()).map(sourceRows => {
          const ds = sourceRows.find(r => r.source === 'draftsharks')
          const boone = sourceRows.find(r => r.source === 'boone')
          const smythe = sourceRows.find(r => r.source === 'smythe')
          const any = ds ?? boone ?? smythe ?? sourceRows[0]
          return {
            canonicalName: any.canonical_name,
            playerName: any.player_name,
            position: normalizePosition(any.position),
            team: any.team,
            draftsharksRank: ds?.rank ?? null,
            booneRank: boone?.rank ?? null,
            smytheRank: smythe?.rank ?? null,
            dsProjection: ds?.projection ?? null,
            dsFloor: ds?.floor_proj ?? null,
            dsCeiling: ds?.ceiling_proj ?? null,
            opponent: any.opponent,
            // Stored bye WEEK number, from whichever source supplied one.
            byeWeek: ds?.bye ?? boone?.bye ?? smythe?.bye ?? null,
          }
        })

        // Draft Sharks' rank is an overall rank; put it on Boone/Smyth's
        // FLEX/QB scale before the three are averaged together.
        setRows(aggregateWeeklyRanks(rescaleDraftSharksRanks(players)))
        setFreshest(rankingRows.reduce((max, r) => (r.pulled_at > max ? r.pulled_at : max), rankingRows[0]?.pulled_at ?? '') || null)
        setLoading(false)
      })

    return () => { cancelled = true }
  }, [scoring, week, weekError, resolved])

  return { rows, week, loading, error, freshest }
}
