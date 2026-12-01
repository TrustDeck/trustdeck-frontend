import type {
  ProjectStatistics,
  ProjectStatisticsCount
} from '../types/ProjectStatistics'

export const MISSING_COUNT = '—'

export type StatisticsRow = {
  name: string
  count: string
}

export type StatisticsDisplay = {
  domains: string
  pseudonyms: string
  entityTypes: string
  entities: string
  pseudonymsByDomain: StatisticsRow[]
  entitiesByType: StatisticsRow[]
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export const formatCount = (value: unknown, language?: string): string =>
  isCount(value)
    ? new Intl.NumberFormat(language || undefined, {
        maximumFractionDigits: 0
      }).format(value)
    : MISSING_COUNT

/** Largest counts first, unknown counts last, equal counts by name. */
export const sortCounts = (
  rows: ProjectStatisticsCount[] | null | undefined
): ProjectStatisticsCount[] =>
  [...(rows ?? [])].sort((left, right) => {
    const leftCount = isCount(left.count) ? left.count : -1
    const rightCount = isCount(right.count) ? right.count : -1
    if (leftCount !== rightCount) return rightCount - leftCount
    return (left.name ?? '').localeCompare(right.name ?? '', undefined, {
      numeric: true,
      sensitivity: 'base'
    })
  })

const toRows = (
  rows: ProjectStatisticsCount[] | null | undefined,
  language?: string
): StatisticsRow[] =>
  sortCounts(rows).map((row) => ({
    name: row.name,
    count: formatCount(row.count, language)
  }))

export const toStatisticsDisplay = (
  statistics: ProjectStatistics,
  language?: string
): StatisticsDisplay => {
  const counts = statistics.counts ?? {}
  return {
    domains: formatCount(counts.domains, language),
    pseudonyms: formatCount(counts.pseudonyms, language),
    entityTypes: formatCount(counts.entityTypes, language),
    entities: formatCount(counts.entities, language),
    pseudonymsByDomain: toRows(statistics.pseudonymsByDomain, language),
    entitiesByType: toRows(statistics.entitiesByType, language)
  }
}

/** The backend refuses abbreviation changes once a project has domains or entity types. */
export const isProjectInUse = (statistics: ProjectStatistics): boolean =>
  (statistics.counts?.domains ?? 0) > 0 ||
  (statistics.counts?.entityTypes ?? 0) > 0
