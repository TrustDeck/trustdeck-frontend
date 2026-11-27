import { describe, expect, it } from 'vitest'
import {
  formatCount,
  isProjectInUse,
  sortCounts,
  toStatisticsDisplay
} from './projectStatistics'

describe('formatCount', () => {
  it('formats numbers for the language', () => {
    expect(formatCount(100310331, 'en')).toBe('100,310,331')
    expect(formatCount(100310331, 'de')).toBe('100.310.331')
    expect(formatCount(0, 'de')).toBe('0')
  })

  it('shows a dash for missing counts', () => {
    expect(formatCount(null, 'en')).toBe('—')
    expect(formatCount(undefined, 'en')).toBe('—')
    expect(formatCount('12', 'en')).toBe('—')
  })
})

describe('sortCounts', () => {
  it('sorts by count descending, then by name, unknown counts last', () => {
    const sorted = sortCounts([
      { name: 'b', count: 5 },
      { name: 'unknown', count: null },
      { name: 'a', count: 5 },
      { name: 'c', count: 10 }
    ])
    expect(sorted.map((row) => row.name)).toEqual(['c', 'a', 'b', 'unknown'])
  })

  it('accepts missing lists', () => {
    expect(sortCounts(null)).toEqual([])
    expect(sortCounts(undefined)).toEqual([])
  })
})

describe('toStatisticsDisplay', () => {
  it('prepares the key figures and breakdowns', () => {
    const display = toStatisticsDisplay(
      {
        counts: {
          domains: 27,
          entityTypes: 3,
          entities: 1200,
          pseudonyms: 100310331
        },
        entitiesByType: [
          { name: 'Sample', count: 200 },
          { name: 'Person', count: 1000 }
        ],
        pseudonymsByDomain: [{ name: 'ishmed', count: 23426852 }]
      },
      'de'
    )
    expect(display).toEqual({
      domains: '27',
      pseudonyms: '100.310.331',
      entityTypes: '3',
      entities: '1.200',
      pseudonymsByDomain: [{ name: 'ishmed', count: '23.426.852' }],
      entitiesByType: [
        { name: 'Person', count: '1.000' },
        { name: 'Sample', count: '200' }
      ]
    })
  })

  it('handles the null counts of older backends', () => {
    const display = toStatisticsDisplay(
      {
        counts: {
          domains: 2,
          entityTypes: 1,
          entities: null,
          pseudonyms: null
        },
        entitiesByType: [{ name: 'Person', count: null }],
        pseudonymsByDomain: null
      },
      'en'
    )
    expect(display.entities).toBe('—')
    expect(display.pseudonyms).toBe('—')
    expect(display.entitiesByType).toEqual([{ name: 'Person', count: '—' }])
    expect(display.pseudonymsByDomain).toEqual([])
  })

  it('handles a response without counts', () => {
    expect(toStatisticsDisplay({}, 'en').domains).toBe('—')
  })
})

describe('isProjectInUse', () => {
  it('is in use with domains or entity types', () => {
    expect(isProjectInUse({ counts: { domains: 1, entityTypes: 0 } })).toBe(
      true
    )
    expect(isProjectInUse({ counts: { domains: 0, entityTypes: 2 } })).toBe(
      true
    )
    expect(isProjectInUse({ counts: { domains: 0, entityTypes: 0 } })).toBe(
      false
    )
    expect(isProjectInUse({})).toBe(false)
  })
})
