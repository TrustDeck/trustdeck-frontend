import { ReactNode, useEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import useProjectStore from '../../stores/ProjectStore'
import useToastStore from '../../stores/ToastStore'
import { useTranslation } from 'react-i18next'
import { HELP_PATH } from '../../configs/publicPages'
import { isProjectEnded } from '../../utils/projectStatus'

/**
 * Pages that only create data, e.g. new entity types or entity registrations with their
 * duplicate check. They are not available in an ended project, which is read-only.
 */
const WRITE_ONLY_PATHS = ['/entity-types/new', '/entities/new', '/entities/duplicates']

/** Where a blocked write-only page sends the user instead, i.e. its read-only overview. */
function readOnlyFallback(pathname: string) {
  return pathname.startsWith('/entity-types') ? '/entity-types' : '/entities'
}

type Props = { children: ReactNode }

export default function RequireProject({ children }: Props) {
  const location = useLocation()
  const selected = useProjectStore((s) => s.selectedProject)
  const showToast = useToastStore((s) => s.show)
  const { t } = useTranslation()

  // Allow reaching /projects (and other public-ish paths) without a selected project
  const allowList = ['/projects', '/projects/new', '/global-settings', '/user-management', '/login', '/callback', '/logged-out', HELP_PATH]
  const isAllowed = allowList.some((p) => location.pathname.startsWith(p))
  const blockedAsReadOnly =
    isProjectEnded(selected) && WRITE_ONLY_PATHS.some((p) => location.pathname.startsWith(p))

  useEffect(() => {
    if (!selected && !isAllowed) {
      showToast({
        severity: 'info',
        summary: t('common:projectRequired.summary'),
        detail: t('common:projectRequired.detail'),
        life: 3000
      })
    }
  }, [isAllowed, selected, showToast, t])

  useEffect(() => {
    if (blockedAsReadOnly) {
      showToast({
        severity: 'info',
        summary: t('common:readOnly.bannerTitle'),
        detail: t('common:readOnly.pageUnavailable'),
        life: 4000
      })
    }
  }, [blockedAsReadOnly, showToast, t])

  if (!selected && !isAllowed) {
    return <Navigate to="/projects" replace state={{ from: location }} />
  }

  if (blockedAsReadOnly) {
    return <Navigate to={readOnlyFallback(location.pathname)} replace />
  }

  return <>{children}</>
}
