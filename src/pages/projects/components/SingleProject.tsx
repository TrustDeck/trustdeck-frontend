import Panel from '@component/common/Panel'
import IconActionButton from '@component/common/IconActionButton'
import { useNavigate, useLocation } from 'react-router-dom'
import { ProjectType } from '../types/ProjectType'
import { formatDate } from '../../../core/utils/date'
import useProjectStore from '../../../core/stores/ProjectStore'
import ProjectService from '../services/ProjectService'
import { useTranslation } from 'react-i18next'
import {
  EyeIcon,
  PencilSquareIcon,
  TrashIcon
} from '@heroicons/react/24/outline'
import ProjectDetailsExpansion from './ProjectDetailsExpansion'
import ReadOnlyBadge from '@component/common/ReadOnlyBadge'
import { isProjectEnded } from '../../../core/utils/projectStatus'

type ExpandedMode = 'view' | 'edit'

interface SingleProjectProps {
  project: ProjectType
  canUpdate?: boolean
  canDelete?: boolean
  permissionsReady?: boolean
  expandedMode?: ExpandedMode | null
  onView?: (project: ProjectType) => void
  onEdit?: (project: ProjectType) => void
  onCloseDetails?: () => void
  onDelete?: (project: ProjectType) => void
  onSaved?: (
    originalAbbreviation: string,
    project: ProjectType,
    image?: string
  ) => void
  onModeChange?: (mode: ExpandedMode) => void
  projectImage?: string
}

export default function SingleProject({
  project,
  canUpdate = false,
  canDelete = false,
  permissionsReady = true,
  expandedMode = null,
  onView,
  onEdit,
  onCloseDetails,
  onDelete,
  onSaved,
  onModeChange,
  projectImage
}: SingleProjectProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const setSelectedProject = useProjectStore(
    (state) => state.setSelectedProject
  )
  const setProjectImage = useProjectStore((state) => state.setProjectImage)
  const setEntities = useProjectStore((state) => state.setEntities)
  const setEntityAttributes = useProjectStore(
    (state) => state.setEntityAttributes
  )
  const { t } = useTranslation()
  const readOnly = isProjectEnded(project)

  async function handleOpenProject() {
    setSelectedProject({
      abbreviation: project.abbreviation,
      name: project.name,
      endDate: project.endDate
    })

    try {
      const image =
        projectImage ??
        (await ProjectService.getProjectImage(project.abbreviation))
      setProjectImage(image)
    } catch (error) {
      console.warn('Failed to load project image', error)
      setProjectImage(undefined)
    }

    try {
      const projectEntities = await ProjectService.getProjectEntities()
      setEntities(projectEntities)
    } catch (error) {
      console.error('Failed to load project entities', error)
      setEntities([])
    }

    try {
      const attributes = await ProjectService.getEntityAttributes()
      setEntityAttributes(attributes)
    } catch (error) {
      console.error(error)
    }

    const from = location.state?.from?.pathname || '/search'
    navigate(from)
  }

  const viewTooltip = t('projects:actions.viewProject')
  const updateTooltip = readOnly
    ? t('common:readOnly.unavailable')
    : canUpdate
      ? t('projects:actions.updateProject')
      : t('settings:updateNotAllowed')
  const deleteTooltip = readOnly
    ? t('common:readOnly.unavailable')
    : !permissionsReady
      ? t('projects:actions.checkingPermissions')
      : canDelete
        ? t('projects:actions.deleteProject')
        : t('projects:actions.deleteNotAllowed')

  return (
    <Panel
      className={`transition-all duration-300 ${
        expandedMode
          ? '!max-w-none'
          : 'hover:bg-gray-50 dark:hover:bg-slate-800/60'
      } ${readOnly ? '!bg-slate-50 text-slate-500 dark:!bg-slate-900/60 dark:text-slate-400' : ''}`}
    >
      <div
        role="button"
        tabIndex={0}
        onClick={handleOpenProject}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            void handleOpenProject()
          }
        }}
        className="cursor-pointer"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            {projectImage ? (
              <img
                src={projectImage}
                alt={t('projects:projectIconAlt', { name: project.name })}
                className={`h-14 w-14 shrink-0 rounded-2xl object-cover ${readOnly ? 'opacity-60 grayscale' : ''}`}
              />
            ) : (
              <div
                className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-lg font-semibold ${
                  readOnly
                    ? 'bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    : 'bg-blue-50 text-color-blue dark:bg-blue-950/50 dark:text-blue-100'
                }`}
              >
                {(project.name || project.abbreviation || '?')
                  .slice(0, 1)
                  .toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              {/* The bottom margin sits on the row, so the badge is centered on the title */}
              <div className="mb-4 flex min-w-0 flex-wrap items-center gap-2">
                <h2
                  className={`td-panel-title !mb-0 truncate ${readOnly ? '!text-slate-500 dark:!text-slate-400' : ''}`}
                  title={project.name}
                >
                  {project.name}
                </h2>
                {readOnly && <ReadOnlyBadge />}
              </div>
              <p className="text-sm text-gray-500 dark:text-gray-300">
                {project.abbreviation}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 gap-2 pt-2">
            <IconActionButton
              disabled={false}
              title={viewTooltip}
              stopPropagation
              onClick={() => onView?.(project)}
            >
              <EyeIcon className="h-5 w-5" />
            </IconActionButton>
            <IconActionButton
              disabled={readOnly || !permissionsReady || !canUpdate}
              title={updateTooltip}
              stopPropagation
              onClick={() => onEdit?.(project)}
            >
              <PencilSquareIcon className="h-5 w-5" />
            </IconActionButton>
            <IconActionButton
              disabled={readOnly || !permissionsReady || !canDelete}
              title={deleteTooltip}
              variant="danger"
              stopPropagation
              onClick={() => onDelete?.(project)}
            >
              <TrashIcon className="h-5 w-5" />
            </IconActionButton>
          </div>
        </div>
        <div className="my-3 flex flex-wrap gap-5">
          {project.startDate && (
            <p>{`${t('projects:startDate')} ${formatDate(project.startDate)}`}</p>
          )}
          {project.endDate && (
            <p className={readOnly ? 'font-semibold' : undefined}>
              {readOnly
                ? t('common:readOnly.endedOn', { date: formatDate(project.endDate) })
                : `${t('projects:endDate')} ${formatDate(project.endDate)}`}
            </p>
          )}
          {Boolean(project.statistics?.totalSubGroups) && (
            <p>
              <strong>{project.statistics?.totalSubGroups}</strong>{' '}
              {t('projects:subgroups', {
                count: project.statistics?.totalSubGroups
              })}
            </p>
          )}
        </div>
      </div>

      {expandedMode && onCloseDetails && onSaved && onModeChange && (
        <ProjectDetailsExpansion
          project={project}
          projectImage={projectImage}
          mode={expandedMode}
          canUpdate={!readOnly && canUpdate}
          canDelete={!readOnly && canDelete}
          permissionsReady={permissionsReady}
          onModeChange={onModeChange}
          onClose={onCloseDetails}
          onDelete={(selectedProject) => onDelete?.(selectedProject)}
          onSaved={onSaved}
        />
      )}
    </Panel>
  )
}
