import useProjectStore from '../stores/ProjectStore'
import { isProjectEnded } from '../utils/projectStatus'

/**
 * Tells whether the selected project has ended. Everything scoped to an ended project is
 * read-only: data can be viewed, but no option that changes it is offered.
 *
 * @returns true when the selected project is read-only
 */
export default function useProjectReadOnly(): boolean {
  return useProjectStore((state) => isProjectEnded(state.selectedProject))
}

/**
 * Tells outside of React whether the selected project has ended.
 *
 * @returns true when the selected project is read-only
 */
export function isSelectedProjectReadOnly(): boolean {
  return isProjectEnded(useProjectStore.getState().selectedProject)
}
