// src/lib/useCurrentWeek.ts
//
// Shared "what NFL week is it" detection. Boone/Smyth only publish the
// current week (unlike Draft Sharks, which publishes all 18 weeks at once),
// so the max week they have data for IS the current week. Used both by the
// Weekly tab's own fetch and by anything that needs to gate "current" ROS/
// trade-value data against a source that hasn't refreshed for the new week
// yet (see freshness.ts).

import { useEffect, useState } from 'react'
import { supabase } from './supabase'

export interface CurrentWeekResult {
  week: number | null
  error: string | null
  // `week == null` is ambiguous on its own: still loading, or the query came
  // back empty? Without this flag consumers wait forever on an empty table.
  resolved: boolean
}

export function useCurrentWeek(): CurrentWeekResult {
  const [week, setWeek] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [resolved, setResolved] = useState(false)

  useEffect(() => {
    let cancelled = false
    // Querying the raw table directly (not the "_latest" view) with a
    // recency floor: this runs on nearly every page load, and the view's
    // DISTINCT ON has to dedupe boone+smythe's entire season of history --
    // every week, not just the current one -- before it can even start
    // sorting for the max. We only want a week number, not a deduped row
    // set, so there's nothing for the view to buy us here.
    const recentCutoff = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString()
    supabase
      .from('in_season_rankings')
      .select('week')
      .in('source', ['boone', 'smythe'])
      .gte('pulled_at', recentCutoff)
      .order('week', { ascending: false })
      .limit(1)
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) {
          console.error('Failed to fetch current week:', error)
          setError(error.message)
          setResolved(true)
          return
        }
        setWeek(data?.[0]?.week ?? null)
        setResolved(true)
      })
    return () => { cancelled = true }
  }, [])

  return { week, error, resolved }
}
