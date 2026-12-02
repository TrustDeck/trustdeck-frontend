import { useTranslation } from 'react-i18next'
import useProjectStore from '../../stores/ProjectStore'
import { isProjectEnded } from '../../utils/projectStatus'
import { formatDate } from '../../utils/date'
import ReadOnlyBadge from './ReadOnlyBadge'

/** Tells the user on every page of an ended project that it can only be viewed. */
export default function ReadOnlyProjectBanner() {
  const { t } = useTranslation()
  const selectedProject = useProjectStore((state) => state.selectedProject)

  if (!selectedProject || !isProjectEnded(selectedProject)) return null

  return (
    <div
      role="status"
      className="mb-4 flex flex-col gap-2 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3 text-sm text-slate-700 sm:flex-row sm:items-center sm:gap-3 dark:border-slate-600 dark:bg-slate-800/70 dark:text-slate-200"
    >
      <ReadOnlyBadge />
      <p>
        {t('common:readOnly.bannerDetail', {
          name: selectedProject.name,
          date: formatDate(selectedProject.endDate)
        })}
      </p>
    </div>
  )
}
