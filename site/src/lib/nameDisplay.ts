// Mobile-width name shortening. A phone forces narrow columns -- Rankings'
// sticky Player column, the per-player headers in Start/Sit, Add/Drop and
// Player Comparison -- where a full name truncates to something like
// "Christian McCa...", which reads as a different player. These short forms
// stay legible without widening the column.

/** "Christian McCaffrey" -> "C. McCaffrey". A single-word name passes through unchanged. */
export function initialLastName(name: string): string {
  const parts = name.trim().split(/\s+/)
  if (parts.length < 2) return name
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`
}

/** "Christian McCaffrey" -> "McCaffrey". A single-word name passes through unchanged. */
export function lastNameOnly(name: string): string {
  const parts = name.trim().split(/\s+/)
  return parts[parts.length - 1]
}
