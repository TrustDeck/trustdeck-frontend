/**
 * Response of GET /projects/{abbreviation}/statistics. Since backend v2.12.0 all counts are
 * always present; older backends return null for the entity and pseudonym counts, because
 * they only counted them on request. Entities count only when they are not deleted and
 * belong to one of the project's own entity types.
 */
export type ProjectStatisticsCount = {
  name: string
  count: number | null
}

export type ProjectStatistics = {
  generatedAt?: string
  project?: {
    name?: string
    abbreviation?: string
    startDate?: string
    endDate?: string
    remainingValiditySeconds?: number | null
  }
  counts?: {
    domains?: number | null
    entityTypes?: number | null
    entities?: number | null
    pseudonyms?: number | null
  }
  entitiesByType?: ProjectStatisticsCount[] | null
  pseudonymsByDomain?: ProjectStatisticsCount[] | null
}
