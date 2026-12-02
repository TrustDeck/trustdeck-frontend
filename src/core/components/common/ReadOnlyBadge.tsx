import { LockClosedIcon } from '@heroicons/react/24/outline'
import { useTranslation } from 'react-i18next'

/** Marks an ended project as read-only. */
export default function ReadOnlyBadge({ className = '' }: { className?: string }) {
  const { t } = useTranslation()

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-slate-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 ${className}`}
    >
      <LockClosedIcon className="h-3.5 w-3.5" aria-hidden="true" />
      {t('common:readOnly.badge')}
    </span>
  )
}
