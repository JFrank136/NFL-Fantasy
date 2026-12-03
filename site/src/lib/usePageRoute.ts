import { useCallback, useEffect, useState } from 'react'
import { NAV_ITEMS, type PageId } from '../nav'

const DEFAULT_PAGE: PageId = 'rankings'
const PAGE_IDS = new Set(NAV_ITEMS.map(n => n.id))

function pathFor(id: PageId): string {
  return id === DEFAULT_PAGE ? '/' : `/${id}`
}

function pageFromPath(pathname: string): PageId {
  const id = pathname.replace(/^\/+/, '')
  return PAGE_IDS.has(id as PageId) ? (id as PageId) : DEFAULT_PAGE
}

/**
 * Keeps the active page in the URL (pushState, no router dependency) so a
 * refresh or a shared link lands back on the same page instead of always
 * resetting to Rankings.
 */
export function usePageRoute(): [PageId, (id: PageId) => void] {
  const [page, setPage] = useState<PageId>(() => pageFromPath(window.location.pathname))

  useEffect(() => {
    const onPopState = () => setPage(pageFromPath(window.location.pathname))
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const navigate = useCallback((id: PageId) => {
    setPage(id)
    const path = pathFor(id)
    if (window.location.pathname !== path) window.history.pushState(null, '', path)
  }, [])

  return [page, navigate]
}
