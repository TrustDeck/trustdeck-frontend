/** Anything that carries a project's end date. */
type ProjectWithEndDate = { endDate?: string | null } | null | undefined

/**
 * Checks whether a project has ended. Deleting a project only sets its end date, so an ended
 * project is still listed but can no longer be changed: it is read-only.
 *
 * @param project the project, or null when none is selected
 * @param now the current time in milliseconds, for tests
 * @returns true when the project has an end date that is not in the future
 */
export function isProjectEnded(project: ProjectWithEndDate, now: number = Date.now()): boolean {
  if (!project?.endDate) return false
  const end = Date.parse(project.endDate)
  return !Number.isNaN(end) && end <= now
}

/**
 * Checks whether a permission action only reads data. All other actions change data and are
 * not offered in an ended project.
 *
 * @param action the permission action, e.g. "pseudonym:read" or "domain:update"
 * @returns true for reading actions
 */
export function isReadAction(action: string): boolean {
  const operation = action.split(':')[1] ?? ''
  return (
    operation === 'read' ||
    operation === 'search' ||
    operation === 'list-all' ||
    operation === 'statistics' ||
    operation.startsWith('read-')
  )
}
