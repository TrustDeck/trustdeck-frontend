import { describe, expect, it } from 'vitest'
import { isProjectEnded, isReadAction } from './projectStatus'

describe('isProjectEnded', () => {
  const now = Date.parse('2026-12-02T12:00:00Z')

  it('treats projects without an end date as active', () => {
    expect(isProjectEnded(null, now)).toBe(false)
    expect(isProjectEnded({}, now)).toBe(false)
    expect(isProjectEnded({ endDate: null }, now)).toBe(false)
  })

  it('treats projects whose end date has passed as ended', () => {
    expect(isProjectEnded({ endDate: '2026-12-02T11:59:59Z' }, now)).toBe(true)
    expect(isProjectEnded({ endDate: '2026-12-02T12:00:00Z' }, now)).toBe(true)
  })

  it('treats projects ending in the future as active', () => {
    expect(isProjectEnded({ endDate: '2026-12-02T12:00:01Z' }, now)).toBe(false)
  })

  it('ignores unparsable end dates', () => {
    expect(isProjectEnded({ endDate: 'not a date' }, now)).toBe(false)
  })
})

describe('isReadAction', () => {
  it('recognizes reading actions', () => {
    for (const action of ['pseudonym:read', 'entity:search', 'domain:list-all', 'project:statistics']) {
      expect(isReadAction(action)).toBe(true)
    }
  })

  it('treats all other actions as changes', () => {
    for (const action of ['pseudonym:create', 'entity:update', 'domain:delete', 'project:manage-permissions', 'pseudonym:create-batch']) {
      expect(isReadAction(action)).toBe(false)
    }
  })
})
