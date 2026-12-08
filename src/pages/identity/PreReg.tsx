import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Fragment } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dialog } from 'primereact/dialog'
import { useTranslation } from 'react-i18next'
import { useAuth } from 'react-oidc-context'
import {
  CheckIcon,
  EyeIcon,
  FingerPrintIcon,
  MagnifyingGlassIcon,
  PencilSquareIcon,
  TrashIcon,
  XMarkIcon
} from '@heroicons/react/24/outline'
import Panel from '../../core/components/common/Panel'
import IconActionButton from '../../core/components/common/IconActionButton'
import PrimaryButton from '../../core/components/form/buttons/PrimaryButton'
import PrimaryOutlinedButton from '../../core/components/form/buttons/PrimaryOutlinedButton'
import SecondaryButton from '../../core/components/form/buttons/SecondaryButton'
import SecondaryOutlinedButton from '../../core/components/form/buttons/SecondaryOutlinedButton'
import useProjectStore from '../../core/stores/ProjectStore'
import useToastStore from '../../core/stores/ToastStore'
import TrustDeck, {
  EntityTypePayload,
  RecordLinkageCandidate,
  TrustDeckHttpError
} from '../../core/services/TrustDeck'
import DynamicEntity from '../search/components/DynamicEntity'
import InlinePseudonymDetail from '../search/components/InlinePseudonymDetail'
import PseudonymService from '../search/services/PseudonymService'
import RecordLinkageCandidateReview from './components/RecordLinkageCandidateReview'
import { pickSchemaData } from '../search/utils/schemaData'
import { readDisplayValue } from '../search/utils/entityDisplay'
import type { Attribute } from '../../core/stores/ProjectStore'
import type { Link } from '../../core/types/Link'
import type { Pseudonym } from '../../core/types/Pseudonym'
import Pagination from '../../core/components/common/Pagination'
import LoadingOverlay from '../../core/components/common/LoadingOverlay'
import SortableHeader from '../../core/components/common/SortableHeader'
import { nextSort, type SortState } from '../../core/utils/sorting'
import EntityColumnSelector from '../search/components/EntityColumnSelector'
import { DEFAULT_ENTITY_PAGE_SIZE } from '../search/stores/SearchResultsStore'
import {
  collectEntityColumns,
  columnSortKey,
  RELEVANCE_SORT_KEY,
  TRUSTDECK_ID_SORT_KEY,
  useVisibleEntityColumns
} from '../search/utils/entityColumns'
import {
  CachedUserAccess,
  canUseEntityTypeAction,
  getCurrentUserAccess
} from '../../core/services/PermissionCache'
import useProjectReadOnly from '../../core/hooks/useProjectReadOnly'

type ModalMode = 'view' | 'create' | 'edit'

/** The search behind the shown page of entity instances. */
type InstancePaging = {
  query: string
  page: number
  pageSize: number
  total: number
  numberOfMatchesExceedsSearchLimit: boolean
  /** The chosen order; null for the backend's default (relevance, or latest update for "*"). */
  sort: SortState | null
}

type Entity = Record<string, any>

function parseTypeDefinition(typeDefinition: unknown): any {
  if (typeof typeDefinition !== 'string')
    return typeDefinition ?? { attributes: [] }

  try {
    return JSON.parse(typeDefinition)
  } catch {
    return { attributes: [] }
  }
}

function asTypeDefinition(
  entry: EntityTypePayload | string
): EntityTypePayload {
  if (typeof entry === 'string') {
    return {
      name: entry,
      version: '',
      typeDefinition: { attributes: [] }
    }
  }
  return {
    ...entry,
    typeDefinition: parseTypeDefinition(entry.typeDefinition)
  }
}

function entityId(entity: Entity | null | undefined) {
  if (!entity) return ''
  return String(
    entity.trustdeckID ??
      entity.trustdeckId ??
      entity.trustDeckId ??
      entity.id ??
      entity.data?.trustdeckID ??
      entity.data?.id ??
      ''
  )
}

function parseRecordLinkageCandidates(body: string): RecordLinkageCandidate[] {
  try {
    const parsed = JSON.parse(body)
    return Array.isArray(parsed)
      ? parsed.filter((candidate): candidate is RecordLinkageCandidate =>
          Boolean(candidate?.entity)
        )
      : []
  } catch {
    return []
  }
}

function resolveLabel(attr: Attribute, language: string) {
  const a = attr as any
  const isGerman = language.toLowerCase().startsWith('de')
  return isGerman
    ? a.label_de || a.labelDe || a.label_en || a.labelEn || attr.name || ''
    : a.label_en || a.labelEn || a.label_de || a.labelDe || attr.name || ''
}

function isNamedDataGroup(attr: Attribute): boolean {
  return (attr as any).layout === 'group' && Boolean(attr.name)
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-'
  if (Array.isArray(value)) return value.map(formatValue).join(', ')
  if (typeof value === 'object') return JSON.stringify(value)
  const raw = String(value)
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) return raw.split('T')[0]
  return raw
}

function setValueAtPath(
  source: Record<string, any>,
  path: Array<string | number>,
  value: any
): Record<string, any> {
  if (!path.length) return source
  const next = structuredClone(source ?? {})
  let cursor: any = next

  for (let i = 0; i < path.length - 1; i++) {
    const current = path[i]
    const following = path[i + 1]

    if (typeof current === 'number') {
      if (!Array.isArray(cursor)) break
      if (cursor[current] === undefined) {
        cursor[current] = typeof following === 'number' ? [] : {}
      }
      cursor = cursor[current]
    } else {
      if (cursor[current] === undefined || cursor[current] === null) {
        cursor[current] = typeof following === 'number' ? [] : {}
      }
      cursor = cursor[current]
    }
  }

  const leaf = path[path.length - 1]
  if (typeof leaf === 'number' && Array.isArray(cursor)) {
    cursor[leaf] = value
  } else if (typeof leaf === 'string') {
    cursor[leaf] = value
  }

  return next
}

function initialValueForAttribute(attr: Attribute): any {
  if (attr.type === 'boolean') return false
  if (attr.type === 'integer' || attr.type === 'number') return ''
  return ''
}

function buildInitialEntityData(
  attributes: Attribute[] = []
): Record<string, any> {
  const data: Record<string, any> = {}

  attributes.forEach((attr) => {
    if (attr.layout === 'row' && Array.isArray(attr.attributes)) {
      Object.assign(data, buildInitialEntityData(attr.attributes))
      return
    }

    if (Array.isArray(attr.attributes)) {
      const nested = buildInitialEntityData(attr.attributes)
      if (isNamedDataGroup(attr) && attr.name) {
        data[attr.name] = attr.repeatable ? [nested] : nested
      } else {
        Object.assign(data, nested)
      }
      return
    }

    if (attr.name) {
      data[attr.name] = isRepeatableLeaf(attr)
        ? [initialValueForAttribute(attr)]
        : initialValueForAttribute(attr)
    }
  })

  return data
}

function isEmptyValue(value: unknown) {
  return value === undefined || value === null || String(value).trim() === ''
}

function normalizeValueForType(attr: Attribute, value: unknown) {
  if (isEmptyValue(value)) return value
  if (attr.type === 'integer') return Number.parseInt(String(value), 10)
  if (attr.type === 'number') return Number(value)
  return value
}

function asRepeatableValues(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (isEmptyValue(value)) return []
  return [value]
}

function isRepeatableLeaf(attr: Attribute) {
  return Boolean(attr.repeatable && !Array.isArray(attr.attributes))
}

function validateSingleLeafValue(
  attr: Attribute,
  value: unknown,
  label: string,
  t: ReturnType<typeof useTranslation>['t'],
  required = Boolean(attr.required)
) {
  const errors: string[] = []
  if (required && isEmptyValue(value)) {
    errors.push(t('identity:crud.requiredFieldError', { field: label }))
    return errors
  }

  if (isEmptyValue(value)) return errors

  if (attr.type === 'integer') {
    const numberValue = Number(value)
    if (!Number.isInteger(numberValue)) {
      errors.push(t('identity:crud.integerFieldError', { field: label }))
    }
  }

  if (attr.type === 'number') {
    const numberValue = Number(value)
    if (Number.isNaN(numberValue)) {
      errors.push(t('identity:crud.numberFieldError', { field: label }))
    }
  }

  if (attr.type === 'date' || attr.type === 'datetime') {
    const parsed = new Date(String(value))
    if (Number.isNaN(parsed.getTime())) {
      errors.push(t('identity:crud.dateFieldError', { field: label }))
    }
  }

  if (attr.type === 'boolean' && typeof value !== 'boolean') {
    errors.push(t('identity:crud.booleanFieldError', { field: label }))
  }

  const minimum = (attr as any).minimum
  const maximum = (attr as any).maximum
  if (
    (attr.type === 'integer' || attr.type === 'number') &&
    !Number.isNaN(Number(value))
  ) {
    const numberValue = Number(value)
    if (typeof minimum === 'number' && numberValue < minimum) {
      errors.push(
        t('identity:crud.minimumFieldError', { field: label, minimum })
      )
    }
    if (typeof maximum === 'number' && numberValue > maximum) {
      errors.push(
        t('identity:crud.maximumFieldError', { field: label, maximum })
      )
    }
  }

  const minLength = (attr as any).minLength
  const maxLength = (attr as any).maxLength
  if (typeof value === 'string') {
    if (typeof minLength === 'number' && value.length < minLength) {
      errors.push(
        t('identity:crud.minLengthFieldError', { field: label, minLength })
      )
    }
    if (typeof maxLength === 'number' && value.length > maxLength) {
      errors.push(
        t('identity:crud.maxLengthFieldError', { field: label, maxLength })
      )
    }
  }

  const enumValues = (attr as any).values ?? attr.enum ?? []
  if (
    Array.isArray(enumValues) &&
    enumValues.length > 0 &&
    !enumValues.includes(value as any)
  ) {
    errors.push(t('identity:crud.enumFieldError', { field: label }))
  }

  return errors
}

function validateLeafAttribute(
  attr: Attribute,
  value: unknown,
  label: string,
  t: ReturnType<typeof useTranslation>['t']
) {
  if (!isRepeatableLeaf(attr)) {
    return validateSingleLeafValue(attr, value, label, t)
  }

  const values = asRepeatableValues(value).filter(
    (entry) => !isEmptyValue(entry)
  )
  if (attr.required && values.length === 0) {
    return [t('identity:crud.requiredFieldError', { field: label })]
  }

  return values.flatMap((entry, index) =>
    validateSingleLeafValue(
      { ...attr, repeatable: false },
      entry,
      `${label} ${index + 1}`,
      t,
      false
    )
  )
}

function validateEntityData(
  attributes: Attribute[] = [],
  data: Record<string, any>,
  language: string,
  t: ReturnType<typeof useTranslation>['t']
) {
  const errors: string[] = []

  const walk = (attrs: Attribute[], context: any) => {
    attrs.forEach((attr) => {
      if (attr.layout === 'row' && Array.isArray(attr.attributes)) {
        walk(attr.attributes, context)
        return
      }

      if (Array.isArray(attr.attributes)) {
        const dataGroup = isNamedDataGroup(attr)
        const groupValue =
          dataGroup && attr.name ? context?.[attr.name] : context
        const entries = Array.isArray(groupValue)
          ? groupValue
          : [groupValue ?? {}]
        entries.forEach((entry) => walk(attr.attributes ?? [], entry ?? {}))
        return
      }

      if (!attr.name) return
      const label = resolveLabel(attr, language)
      errors.push(
        ...validateLeafAttribute(attr, context?.[attr.name], label, t)
      )
    })
  }

  walk(attributes, data)
  return errors
}

function coerceEntityDataTypes(
  attributes: Attribute[] = [],
  data: Record<string, any>
): Record<string, any> {
  const next = structuredClone(data ?? {})

  const walk = (attrs: Attribute[], context: any) => {
    attrs.forEach((attr) => {
      if (attr.layout === 'row' && Array.isArray(attr.attributes)) {
        walk(attr.attributes, context)
        return
      }

      if (Array.isArray(attr.attributes)) {
        const dataGroup = isNamedDataGroup(attr)
        const groupValue =
          dataGroup && attr.name ? context?.[attr.name] : context
        const entries = Array.isArray(groupValue)
          ? groupValue
          : [groupValue ?? {}]
        entries.forEach((entry) => walk(attr.attributes ?? [], entry ?? {}))
        return
      }

      if (!attr.name || !(attr.name in context)) return
      const value = context[attr.name]
      if (isRepeatableLeaf(attr)) {
        context[attr.name] = asRepeatableValues(value)
          .filter((entry) => !isEmptyValue(entry))
          .map((entry) =>
            normalizeValueForType({ ...attr, repeatable: false }, entry)
          )
        return
      }
      context[attr.name] = normalizeValueForType(attr, value)
    })
  }

  walk(attributes, next)
  return next
}

function shouldKeepOptionalEmpty(attr: Attribute) {
  return Boolean(attr.required)
}

function pruneEmptyOptionalEntityData(
  attributes: Attribute[] = [],
  data: Record<string, any>
): Record<string, any> {
  const pruneAttributes = (
    attrs: Attribute[],
    context: any
  ): Record<string, any> => {
    const result: Record<string, any> = {}

    attrs.forEach((attr) => {
      if (attr.layout === 'row' && Array.isArray(attr.attributes)) {
        Object.assign(result, pruneAttributes(attr.attributes, context ?? {}))
        return
      }

      if (Array.isArray(attr.attributes)) {
        const dataGroup = isNamedDataGroup(attr)
        if (!dataGroup || !attr.name) {
          Object.assign(result, pruneAttributes(attr.attributes, context ?? {}))
          return
        }

        const groupValue = context?.[attr.name]
        if (groupValue === undefined || groupValue === null) {
          if (attr.required) result[attr.name] = groupValue
          return
        }

        if (Array.isArray(groupValue)) {
          const prunedEntries = groupValue
            .map((entry) => pruneAttributes(attr.attributes ?? [], entry ?? {}))
            .filter((entry) => Object.keys(entry).length > 0 || attr.required)

          if (prunedEntries.length > 0 || attr.required) {
            result[attr.name] = prunedEntries
          }
          return
        }

        if (typeof groupValue === 'object') {
          const prunedGroup = pruneAttributes(attr.attributes ?? [], groupValue)
          if (Object.keys(prunedGroup).length > 0 || attr.required) {
            result[attr.name] = prunedGroup
          }
          return
        }

        if (!isEmptyValue(groupValue) || attr.required) {
          result[attr.name] = groupValue
        }
        return
      }

      if (
        !attr.name ||
        !Object.prototype.hasOwnProperty.call(context ?? {}, attr.name)
      )
        return
      const value = context[attr.name]
      if (isRepeatableLeaf(attr)) {
        const values = asRepeatableValues(value).filter(
          (entry) => !isEmptyValue(entry)
        )
        if (values.length === 0 && !shouldKeepOptionalEmpty(attr)) return
        result[attr.name] = values
        return
      }
      if (isEmptyValue(value) && !shouldKeepOptionalEmpty(attr)) return
      result[attr.name] = value
    })

    return result
  }

  return pruneAttributes(attributes, data ?? {})
}

function pseudonymsToLinks(pseudonyms: any[] = []): Array<{
  group: string
  pseudonym: string
  children?: Array<{ group: string; pseudonym: string; children?: any[] }>
}> {
  return pseudonyms
    .map((pseudonym) => ({
      group: pseudonym?.domainName ?? pseudonym?.group ?? '',
      pseudonym: pseudonym?.psn ?? pseudonym?.pseudonym ?? '',
      children: Array.isArray(pseudonym?.children)
        ? pseudonymsToLinks(pseudonym.children)
        : undefined
    }))
    .filter((link) => link.group || link.pseudonym)
}

function updateLinkedPseudonym(
  links: unknown,
  previousDomain: string,
  previousPseudonym: string,
  nextDomain: string,
  nextPseudonym: string
): Link[] {
  const normalizedLinks = Array.isArray(links)
    ? (links as Link[])
    : links
      ? [links as Link]
      : []

  return normalizedLinks.map((link) => {
    const matches =
      link.group === previousDomain && link.pseudonym === previousPseudonym

    return {
      ...link,
      group: matches ? nextDomain : link.group,
      pseudonym: matches ? nextPseudonym : link.pseudonym,
      children: link.children?.length
        ? updateLinkedPseudonym(
            link.children,
            previousDomain,
            previousPseudonym,
            nextDomain,
            nextPseudonym
          )
        : link.children
    }
  })
}

function removeLinkedPseudonym(
  links: unknown,
  domainName: string,
  pseudonym: string
): Link[] {
  const normalizedLinks = Array.isArray(links)
    ? (links as Link[])
    : links
      ? [links as Link]
      : []

  return normalizedLinks.flatMap((link) => {
    if (link.group === domainName && link.pseudonym === pseudonym) return []

    return [
      {
        ...link,
        children: link.children?.length
          ? removeLinkedPseudonym(link.children, domainName, pseudonym)
          : link.children
      }
    ]
  })
}

export default function PreReg() {
  const navigate = useNavigate()
  const projectReadOnly = useProjectReadOnly()
  const auth = useAuth()
  const { t, i18n } = useTranslation(['identity', 'entityBuilder', 'search'])
  const showToast = useToastStore((state) => state.show)
  const { selectedProject, setEntities, setEntityAttributes } =
    useProjectStore()

  const [typeDefinitions, setTypeDefinitions] = useState<EntityTypePayload[]>(
    []
  )
  const [selectedTypeName, setSelectedTypeName] = useState<string>('')
  const [typeSearchQuery, setTypeSearchQuery] = useState('')
  const [loadingTypes, setLoadingTypes] = useState(true)
  const [loadingInstances, setLoadingInstances] = useState(false)
  const [instances, setInstances] = useState<Entity[]>([])
  const [hasSearchedInstances, setHasSearchedInstances] = useState(false)
  const [query, setQuery] = useState('')
  // The search behind the shown page of instances; the backend pages and sorts them
  const [instancePaging, setInstancePaging] = useState<InstancePaging | null>(
    null
  )
  const [instancePageLoading, setInstancePageLoading] = useState(false)
  const [instanceSortNotice, setInstanceSortNotice] = useState('')
  const [permissionAccess, setPermissionAccess] =
    useState<CachedUserAccess | null>(null)
  const [permissionsReady, setPermissionsReady] = useState(false)
  const [backendDeniedActions, setBackendDeniedActions] = useState<string[]>([])
  const [modalOpen, setModalOpen] = useState(false)
  const [modalMode, setModalMode] = useState<ModalMode>('view')
  const [managementTab, setManagementTab] = useState<'search' | 'add'>('search')
  const [formData, setFormData] = useState<Record<string, any>>({})
  const [selectedInstance, setSelectedInstance] =
    useState<Entity | null>(null)
  const [linkedPseudonym, setLinkedPseudonym] = useState<Pseudonym | null>(
    null
  )
  const [linkedPseudonymDomain, setLinkedPseudonymDomain] = useState('')
  const [loadingLinkedPseudonym, setLoadingLinkedPseudonym] = useState(false)
  const [linkageCandidates, setLinkageCandidates] = useState<
    RecordLinkageCandidate[]
  >([])
  const [linkageOriginalData, setLinkageOriginalData] = useState<
    Record<string, any>
  >({})
  const [saving, setSaving] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const createPanelRef = useRef<HTMLDivElement | null>(null)

  const selectedType = useMemo(
    () =>
      typeDefinitions.find((type) => type.name === selectedTypeName) ?? null,
    [selectedTypeName, typeDefinitions]
  )

  const filteredTypeDefinitions = useMemo(() => {
    const normalizedQuery = typeSearchQuery.trim().toLowerCase()
    if (!normalizedQuery) return typeDefinitions
    return typeDefinitions.filter((type) =>
      [type.name, type.associatedDomainName]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(normalizedQuery))
    )
  }, [typeDefinitions, typeSearchQuery])

  const visibleTypeDefinitions = useMemo(
    () =>
      typeSearchQuery.trim()
        ? filteredTypeDefinitions
        : filteredTypeDefinitions.slice(0, 5),
    [filteredTypeDefinitions, typeSearchQuery]
  )

  const selectedSchemaAttributes = useMemo(() => {
    const definition = parseTypeDefinition(selectedType?.typeDefinition)
    return Array.isArray(definition?.attributes) ? definition.attributes : []
  }, [selectedType])

  const allColumns = useMemo(
    () => collectEntityColumns(selectedSchemaAttributes, i18n.language),
    [i18n.language, selectedSchemaAttributes]
  )
  const [visibleColumns, setVisibleColumnPaths] = useVisibleEntityColumns(
    selectedProject?.abbreviation ?? '',
    selectedTypeName,
    allColumns
  )

  useEffect(() => {
    let active = true
    if (!auth.user?.access_token) {
      setPermissionAccess(null)
      setPermissionsReady(false)
      return () => {
        active = false
      }
    }

    setPermissionsReady(false)
    TrustDeck.instance().setToken(auth.user.access_token)
    getCurrentUserAccess(false)
      .then((access) => {
        if (active) setPermissionAccess(access)
      })
      .catch((error) => {
        console.warn('Could not load entity instance permissions', error)
        if (active) setPermissionAccess(null)
      })
      .finally(() => {
        if (active) setPermissionsReady(true)
      })

    return () => {
      active = false
    }
  }, [auth.user?.access_token])

  const selectedProjectAbbreviation = selectedProject?.abbreviation

  useEffect(() => {
    setBackendDeniedActions([])
  }, [selectedProjectAbbreviation, auth.user?.access_token])

  const markBackendDenied = useCallback((action: string) => {
    setBackendDeniedActions((current) =>
      current.includes(action) ? current : [...current, action]
    )
  }, [])

  const isBackendDenied = useCallback(
    (action: string) => backendDeniedActions.includes(action),
    [backendDeniedActions]
  )

  const canSearchByPermission = canUseEntityTypeAction(
    permissionAccess,
    selectedProjectAbbreviation,
    selectedTypeName,
    'entity:search'
  )
  const canSearchInstances =
    permissionsReady &&
    !isBackendDenied('entity:search') &&
    canSearchByPermission
  const canCreateByPermission = canUseEntityTypeAction(
    permissionAccess,
    selectedProjectAbbreviation,
    selectedTypeName,
    'entity:create'
  )
  const canCreateInstances =
    permissionsReady &&
    !isBackendDenied('entity:create') &&
    canCreateByPermission
  const canReadByPermission = canUseEntityTypeAction(
    permissionAccess,
    selectedProjectAbbreviation,
    selectedTypeName,
    'entity:read'
  )
  const canReadInstances =
    permissionsReady &&
    !isBackendDenied('entity:read') &&
    (canReadByPermission || canSearchInstances)
  const canUpdateByPermission = canUseEntityTypeAction(
    permissionAccess,
    selectedProjectAbbreviation,
    selectedTypeName,
    'entity:update'
  )
  const canUpdateInstances =
    permissionsReady &&
    !isBackendDenied('entity:update') &&
    canUpdateByPermission
  const canDeleteByPermission = canUseEntityTypeAction(
    permissionAccess,
    selectedProjectAbbreviation,
    selectedTypeName,
    'entity:delete'
  )
  const canDeleteInstances =
    permissionsReady &&
    !isBackendDenied('entity:delete') &&
    canDeleteByPermission
  const permissionLoadingOrDenied = !permissionsReady || !canSearchInstances

  // The backend delivers the instances paged and sorted
  const visibleInstances = instances
  const listsAllInstances = !instancePaging || instancePaging.query === '*'
  const relevanceActive =
    Boolean(instancePaging) &&
    !listsAllInstances &&
    (!instancePaging?.sort || instancePaging.sort.key === RELEVANCE_SORT_KEY)
  const headerSort: SortState | null =
    instancePaging?.sort && instancePaging.sort.key !== RELEVANCE_SORT_KEY
      ? instancePaging.sort
      : null

  const fetchTypes = useCallback(async () => {
    if (!selectedProject?.abbreviation) {
      setLoadingTypes(false)
      setTypeDefinitions([])
      return
    }

    setLoadingTypes(true)
    try {
      const fetched = await TrustDeck.instance().getProjectEntities('*')
      const definitions = fetched
        .map(asTypeDefinition)
        .filter((type) => typeof type.name === 'string' && type.name.trim())

      setTypeDefinitions(definitions)
      setEntities(definitions.map((type) => type.name))
      setEntityAttributes(
        definitions.map((type) => ({
          name: type.name,
          typeDefinition: {
            attributes: ((type.typeDefinition as any)?.attributes ??
              []) as Attribute[]
          }
        }))
      )
      setSelectedTypeName((current) => {
        if (current && definitions.some((type) => type.name === current))
          return current
        return definitions[0]?.name ?? ''
      })
    } catch (error) {
      console.error('Failed to load entity types', error)
      setTypeDefinitions([])
      showToast({
        severity: 'error',
        summary: t('identity:crud.loadTypes'),
        detail:
          error instanceof Error
            ? error.message
            : t('identity:crud.loadTypesFailed'),
        life: 5000
      })
    } finally {
      setLoadingTypes(false)
    }
  }, [
    selectedProject?.abbreviation,
    setEntities,
    setEntityAttributes,
    showToast,
    t
  ])

  const normalizeInstance = useCallback(
    (entry: any): Entity => {
      const data =
        entry?.data && typeof entry.data === 'object'
          ? entry.data
          : (entry ?? {})
      return {
        ...entry,
        data,
        entityTypeName: entry?.entityTypeName ?? selectedTypeName,
        type: entry?.type ?? selectedTypeName
      }
    },
    [selectedTypeName]
  )

  const attachPseudonymLinks = useCallback(
    async (instance: Entity) => {
      const identifier = entityId(instance)
      if (!selectedTypeName || !identifier) return instance

      try {
        const pseudonyms = await TrustDeck.instance().getEntityPseudonyms(
          selectedTypeName,
          identifier,
          selectedProject?.abbreviation
        )
        return {
          ...instance,
          links: pseudonymsToLinks(Array.isArray(pseudonyms) ? pseudonyms : [])
        }
      } catch (error) {
        if (
          error instanceof TrustDeckHttpError &&
          [403, 404, 422].includes(error.status)
        ) {
          return instance
        }
        return instance
      }
    },
    [selectedProject?.abbreviation, selectedTypeName]
  )

  const searchInstances = useCallback(
    async (
      typeName = selectedTypeName,
      searchQuery = '',
      options: {
        page?: number
        pageSize?: number
        sort?: SortState | null
        /** The column label for the notice when the backend refuses the order. */
        column?: string
      } = {}
    ) => {
      if (!typeName) return
      if (!canSearchInstances) {
        if (permissionsReady) {
          showToast({
            severity: 'warn',
            summary: t('identity:crud.search'),
            detail: t('identity:crud.noSearchPermission'),
            life: 4000
          })
        }
        return
      }

      // A new search replaces the table; other pages or orders keep it while loading
      const newSearch = options.page === undefined
      const page = options.page ?? 0
      const pageSize =
        options.pageSize ?? instancePaging?.pageSize ?? DEFAULT_ENTITY_PAGE_SIZE
      const sort =
        options.sort === undefined
          ? newSearch
            ? null
            : (instancePaging?.sort ?? null)
          : options.sort
      setInstanceSortNotice('')
      if (newSearch) setLoadingInstances(true)
      else setInstancePageLoading(true)
      setHasSearchedInstances(true)
      try {
        const normalizedQuery = searchQuery?.trim() || '*'
        const result = await TrustDeck.instance().searchEntitiesPage(
          typeName,
          normalizedQuery,
          page,
          pageSize,
          sort
        )
        setInstances(result.items.map(normalizeInstance))
        setInstancePaging({
          query: normalizedQuery,
          page,
          pageSize,
          total: result.total,
          numberOfMatchesExceedsSearchLimit: result.numberOfMatchesExceedsSearchLimit,
          sort
        })
      } catch (error) {
        if (error instanceof TrustDeckHttpError && error.status === 422) {
          // Too many matches to sort by an attribute without a sort index; keep the shown page
          setInstanceSortNotice(
            t('search:sorting.narrowSearch', {
              count: instancePaging?.total ?? 0,
              column: options.column ?? ''
            })
          )
          return
        }
        if (error instanceof TrustDeckHttpError && error.status === 403) {
          markBackendDenied('entity:search')
          setInstances([])
          showToast({
            severity: 'warn',
            summary: t('identity:crud.search'),
            detail: t('identity:crud.noSearchPermission'),
            life: 5000
          })
          return
        }

        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('404')) {
          setInstances([])
        } else {
          console.error('Failed to load entity instances', error)
          showToast({
            severity: 'error',
            summary: t('identity:crud.search'),
            detail:
              error instanceof Error
                ? error.message
                : t('identity:crud.searchFailed'),
            life: 5000
          })
        }
      } finally {
        setLoadingInstances(false)
        setInstancePageLoading(false)
      }
    },
    [
      canSearchInstances,
      instancePaging?.pageSize,
      instancePaging?.sort,
      instancePaging?.total,
      markBackendDenied,
      normalizeInstance,
      permissionsReady,
      selectedTypeName,
      showToast,
      t
    ]
  )

  useEffect(() => {
    fetchTypes()
  }, [fetchTypes])

  useEffect(() => {
    setInstances([])
    setInstancePaging(null)
    setInstanceSortNotice('')
    setHasSearchedInstances(false)
    setSelectedInstance(null)
    setLinkedPseudonym(null)
    setLinkedPseudonymDomain('')
    setLinkageCandidates([])
    setLinkageOriginalData({})
    setModalOpen(false)
    setManagementTab('search')
    setQuery('')
  }, [selectedTypeName])

  useEffect(() => {
    if (!selectedTypeName || !canSearchInstances) return
    void searchInstances(selectedTypeName)
  }, [canSearchInstances, searchInstances, selectedTypeName])

  const openCreateModal = () => {
    if (!selectedType) return
    if (!canCreateInstances) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.create'),
        detail: t('identity:crud.noCreatePermission'),
        life: 4000
      })
      return
    }
    setModalMode('create')
    setSelectedInstance(null)
    setLinkageCandidates([])
    setLinkageOriginalData({})
    setFormData(buildInitialEntityData(selectedSchemaAttributes))
    setModalOpen(true)
    setManagementTab('add')
    window.requestAnimationFrame(() => {
      createPanelRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      })
    })
  }

  const openViewModal = async (instance: Entity) => {
    if (!canReadInstances) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.view'),
        detail: t('identity:crud.noReadPermission'),
        life: 4000
      })
      return
    }
    setModalMode('view')
    setSelectedInstance(instance)
    setFormData(instance.data ?? {})
    setLinkedPseudonym(null)
    setLinkedPseudonymDomain('')
    setModalOpen(true)

    const enrichedInstance = await attachPseudonymLinks(instance)
    setSelectedInstance(enrichedInstance)
  }

  const openEditModal = async (instance: Entity) => {
    if (!canUpdateInstances) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.edit'),
        detail: t('identity:crud.noUpdatePermission'),
        life: 4000
      })
      return
    }
    setModalMode('edit')
    setSelectedInstance(instance)
    setFormData(
      selectedSchemaAttributes.length
        ? pickSchemaData(selectedSchemaAttributes, instance.data ?? {})
        : (instance.data ?? {})
    )
    setModalOpen(true)
    setLinkedPseudonym(null)
    setLinkedPseudonymDomain('')

    const enrichedInstance = await attachPseudonymLinks(instance)
    setSelectedInstance(enrichedInstance)
  }

  const closeModal = () => {
    if (saving) return
    setModalOpen(false)
    setSelectedInstance(null)
    setLinkedPseudonym(null)
    setLinkedPseudonymDomain('')
    setLinkageCandidates([])
    setLinkageOriginalData({})
    setManagementTab('search')
  }

  const generatePseudonymForEntity = (instance: Entity) => {
    const identifier = entityId(instance)
    if (!identifier) return
    navigate('/pseudonyms', {
      state: {
        entity: {
          identifier,
          identifierType: 'TrustDeckID',
          entityTypeName: selectedTypeName,
          displayName: identifier
        }
      }
    })
  }

  const handleFieldChange = (path: Array<string | number>, value: any) => {
    setFormData((prev) => setValueAtPath(prev, path, value))
    if (modalMode === 'create' && linkageCandidates.length > 0) {
      setLinkageCandidates([])
      setLinkageOriginalData({})
    }
  }

  const openLinkedPseudonym = async (
    domainName: string,
    pseudonymValue: string
  ) => {
    if (!pseudonymValue || loadingLinkedPseudonym) return

    setLoadingLinkedPseudonym(true)
    try {
      const result = await PseudonymService.searchPseudonym(
        pseudonymValue,
        domainName || undefined
      )
      if (!result) throw new Error(t('search:pseudonym.notFound'))

      const normalized = {
        ...result,
        domainName: result.domainName || domainName
      }
      setLinkedPseudonym(normalized)
      setLinkedPseudonymDomain(normalized.domainName)
    } catch (error) {
      console.error('Failed to load linked pseudonym', error)
      showToast({
        severity: 'error',
        summary: t('search:pseudonymView'),
        detail:
          error instanceof Error
            ? error.message
            : t('search:pseudonym.loadFailed'),
        life: 4500
      })
    } finally {
      setLoadingLinkedPseudonym(false)
    }
  }

  const prepareEntityData = (
    inputData: Record<string, any>
  ): Record<string, any> | null => {
    const pickedData = selectedSchemaAttributes.length
      ? pickSchemaData(selectedSchemaAttributes, inputData)
      : inputData
    const dataForValidation = selectedSchemaAttributes.length
      ? pruneEmptyOptionalEntityData(selectedSchemaAttributes, pickedData)
      : pickedData
    const validationErrors = validateEntityData(
      selectedSchemaAttributes,
      dataForValidation,
      i18n.language,
      t
    )

    if (validationErrors.length > 0) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.validationFailed'),
        detail: validationErrors.slice(0, 3).join(' '),
        life: 6000
      })
      return null
    }

    return selectedSchemaAttributes.length
      ? coerceEntityDataTypes(selectedSchemaAttributes, dataForValidation)
      : dataForValidation
  }

  const showResolvedEntity = async (
    rawEntity: Entity,
    fallbackData: Record<string, any>,
    successMessage: string
  ) => {
    const normalized = await attachPseudonymLinks(
      normalizeInstance({
        ...rawEntity,
        data: rawEntity?.data ?? fallbackData
      })
    )
    const identifier = entityId(normalized)
    setInstances((current) => [
      normalized,
      ...current.filter((entry) => entityId(entry) !== identifier)
    ])
    setHasSearchedInstances(true)
    setSelectedInstance(normalized)
    setLinkageCandidates([])
    setLinkageOriginalData({})
    setModalMode('view')
    setManagementTab('search')
    setFormData(normalized.data ?? fallbackData)
    showToast({
      severity: 'success',
      summary: t('identity:crud.create'),
      detail: successMessage,
      life: 4000
    })
  }

  const handleUseLinkageCandidate = async (
    candidate: RecordLinkageCandidate
  ) => {
    if (!candidate?.entity) return
    setSaving(true)
    try {
      await showResolvedEntity(
        candidate.entity,
        candidate.entity.data ?? {},
        t('identity:crud.candidateSelectedSuccess')
      )
    } finally {
      setSaving(false)
    }
  }

  const handleCreateOriginalAfterReview = async () => {
    if (!selectedTypeName || !canCreateInstances) return
    const dataToSave = prepareEntityData(linkageOriginalData)
    if (!dataToSave) return

    setSaving(true)
    try {
      const creationResult = await TrustDeck.instance().postEntityWithResult(
        selectedTypeName,
        { data: dataToSave },
        'CREATE_ORIGINAL'
      )
      await showResolvedEntity(
        creationResult.entity,
        dataToSave,
        creationResult.created
          ? t('identity:crud.createSuccess')
          : t('identity:crud.existingEntityReturned')
      )
    } catch (error) {
      if (error instanceof TrustDeckHttpError && error.status === 409) {
        showToast({
          severity: 'error',
          summary: t('identity:crud.resolveLinkageFailed'),
          detail: t('identity:crud.createOriginalBackendRequired'),
          life: 7000
        })
        return
      }
      if (error instanceof TrustDeckHttpError && error.status === 403) {
        markBackendDenied('entity:create')
      }
      console.error('Failed to create the original entity after linkage review', error)
      showToast({
        severity: 'error',
        summary: t('identity:crud.resolveLinkageFailed'),
        detail:
          error instanceof Error
            ? error.message
            : t('identity:crud.saveFailed'),
        life: 5000
      })
    } finally {
      setSaving(false)
    }
  }

  const handleMergeLinkageCandidate = async (
    candidate: RecordLinkageCandidate,
    mergedData: Record<string, any>
  ) => {
    if (!selectedTypeName || !canUpdateInstances) return
    const identifier = entityId(candidate.entity)
    if (!identifier) return
    const dataToSave = prepareEntityData(mergedData)
    if (!dataToSave) return

    setSaving(true)
    try {
      const response = await TrustDeck.instance().putEntity(
        selectedTypeName,
        { data: dataToSave },
        identifier
      )
      const updated = {
        ...candidate.entity,
        ...(response && typeof response === 'object' ? response : {}),
        data: (response as any)?.data ?? dataToSave
      }
      await showResolvedEntity(
        updated,
        dataToSave,
        t('identity:crud.mergeCandidateSuccess')
      )
    } catch (error) {
      if (error instanceof TrustDeckHttpError && error.status === 403) {
        markBackendDenied('entity:update')
        showToast({
          severity: 'warn',
          summary: t('identity:crud.update'),
          detail: t('identity:crud.noUpdatePermission'),
          life: 5000
        })
        return
      }
      console.error('Failed to merge the entered entity into a linkage candidate', error)
      showToast({
        severity: 'error',
        summary: t('identity:crud.resolveLinkageFailed'),
        detail:
          error instanceof Error
            ? error.message
            : t('identity:crud.saveFailed'),
        life: 5000
      })
    } finally {
      setSaving(false)
    }
  }

  const handleSave = async () => {
    if (!selectedTypeName) return

    if (modalMode === 'create' && !canCreateInstances) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.create'),
        detail: t('identity:crud.noCreatePermission'),
        life: 4000
      })
      return
    }

    if (modalMode === 'edit' && !canUpdateInstances) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.update'),
        detail: t('identity:crud.noUpdatePermission'),
        life: 4000
      })
      return
    }

    const dataToSave = prepareEntityData(formData)
    if (!dataToSave) return

    setSaving(true)
    try {
      if (modalMode === 'create') {
        const creationResult = await TrustDeck.instance().postEntityWithResult(
          selectedTypeName,
          { data: dataToSave }
        )
        await showResolvedEntity(
          creationResult.entity,
          dataToSave,
          creationResult.created
            ? t('identity:crud.createSuccess')
            : t('identity:crud.existingEntityReturned')
        )
      } else if (modalMode === 'edit' && selectedInstance) {
        const identifier = entityId(selectedInstance)
        await TrustDeck.instance().putEntity(
          selectedTypeName,
          { data: dataToSave },
          identifier
        )
        const updated = { ...selectedInstance, data: dataToSave }
        setInstances((current) =>
          current.map((entry) =>
            entityId(entry) === identifier ? updated : entry
          )
        )
        setSelectedInstance(updated)
        setModalMode('view')
        setFormData(dataToSave)
        showToast({
          severity: 'success',
          summary: t('identity:crud.update'),
          detail: t('identity:crud.updateSuccess'),
          life: 3000
        })
      }
    } catch (error) {
      if (
        modalMode === 'create' &&
        error instanceof TrustDeckHttpError &&
        error.status === 409
      ) {
        const candidates = parseRecordLinkageCandidates(error.body)
        if (candidates.length > 0) {
          setLinkageCandidates(candidates)
          setLinkageOriginalData(structuredClone(dataToSave))
          showToast({
            severity: 'warn',
            summary: t('identity:crud.linkageConflictTitle'),
            detail: t('identity:crud.linkageConflictText', {
              count: candidates.length
            }),
            life: 6000
          })
          return
        }
      }

      if (error instanceof TrustDeckHttpError && error.status === 403) {
        markBackendDenied(
          modalMode === 'create' ? 'entity:create' : 'entity:update'
        )
        showToast({
          severity: 'warn',
          summary: t('identity:crud.save'),
          detail:
            modalMode === 'create'
              ? t('identity:crud.noCreatePermission')
              : t('identity:crud.noUpdatePermission'),
          life: 5000
        })
        return
      }

      console.error('Failed to save entity instance', error)
      showToast({
        severity: 'error',
        summary: t('identity:crud.save'),
        detail:
          error instanceof Error
            ? error.message
            : t('identity:crud.saveFailed'),
        life: 5000
      })
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!selectedTypeName || !selectedInstance) return
    if (!canDeleteInstances) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.delete'),
        detail: t('identity:crud.noDeletePermission'),
        life: 4000
      })
      setDeleteConfirmOpen(false)
      return
    }

    setDeleting(true)
    try {
      const identifier = entityId(selectedInstance)
      await TrustDeck.instance().deleteEntity(selectedTypeName, identifier)
      setInstances((current) =>
        current.filter((entry) => entityId(entry) !== identifier)
      )
      setDeleteConfirmOpen(false)
      setModalOpen(false)
      setSelectedInstance(null)
      showToast({
        severity: 'success',
        summary: t('identity:crud.delete'),
        detail: t('identity:crud.deleteSuccess'),
        life: 3000
      })
    } catch (error) {
      if (error instanceof TrustDeckHttpError && error.status === 403) {
        markBackendDenied('entity:delete')
        showToast({
          severity: 'warn',
          summary: t('identity:crud.delete'),
          detail: t('identity:crud.noDeletePermission'),
          life: 5000
        })
        return
      }

      console.error('Failed to delete entity instance', error)
      showToast({
        severity: 'error',
        summary: t('identity:crud.delete'),
        detail:
          error instanceof Error
            ? error.message
            : t('identity:crud.deleteFailed'),
        life: 5000
      })
    } finally {
      setDeleting(false)
    }
  }

  const modalTitle =
    modalMode === 'create'
      ? t('identity:crud.createEntity', { type: selectedTypeName })
      : modalMode === 'edit'
        ? t('identity:crud.editEntity', { type: selectedTypeName })
        : t('identity:crud.viewEntity', { type: selectedTypeName })

  /** Loads another page or order of the current instance search. */
  const loadInstancePage = (options: {
    page: number
    pageSize?: number
    sort?: SortState | null
    column?: string
  }) => {
    if (!instancePaging) return
    void searchInstances(selectedTypeName, instancePaging.query, options)
  }

  const sortInstances = (key: string) => {
    const column = visibleColumns.find(
      (candidate) => columnSortKey(candidate.path) === key
    )
    loadInstancePage({
      page: 0,
      sort: nextSort(headerSort, key),
      column: column?.label || column?.path || t('identity:crud.identifier')
    })
  }

  const handleSearchClick = () => {
    const normalizedQuery = query.trim()
    if (!normalizedQuery) {
      showToast({
        severity: 'warn',
        summary: t('identity:crud.search'),
        detail: t('identity:crud.enterSearchTerm'),
        life: 3500
      })
      return
    }
    searchInstances(selectedTypeName, normalizedQuery)
  }

  return (
    <div className="td-page-shell">
      <div className="td-page-content flex w-full flex-col gap-6">
        <div className="td-page-header !mb-0">
          <h1 className="td-page-title">{t('identity:crud.title')}</h1>
          <p className="td-page-subtitle">{t('identity:crud.subtitle')}</p>
        </div>

        <Panel
          noMaxWidth
          className="mx-auto w-full"
          title={t('identity:crud.entityTypeSearchContext')}
        >
          <p className="td-section-subtitle mb-5">
            {t('identity:crud.entityTypeSearchContextHint')}
          </p>
          {loadingTypes ? (
            <div className="py-10 text-center text-gray-500 dark:text-gray-300">
              {t('entityBuilder:loadingEntityTypes')}
            </div>
          ) : typeDefinitions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center dark:border-slate-700 dark:bg-slate-900">
              <h2 className="td-section-title">
                {t('entityBuilder:noEntityTypesTitle')}
              </h2>
              <p className="mx-auto mt-3 max-w-2xl text-gray-600 dark:text-gray-300">
                {t('entityBuilder:noEntityTypesIdentityDetail')}
              </p>
              {!projectReadOnly && (
                <div className="mt-6 flex justify-center">
                  <PrimaryButton
                    label={t('entityBuilder:openEntityBuilder')}
                    onClick={() => navigate('/entity-types/new')}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <label className="block">
                <span className="td-field-label mb-1 block">
                  {t('identity:crud.entityTypeSearchLabel')}
                </span>
                <input
                  type="search"
                  value={typeSearchQuery}
                  onChange={(event) => setTypeSearchQuery(event.target.value)}
                  placeholder={t('identity:crud.entityTypeSearchPlaceholder')}
                  className="h-11 w-full rounded-lg border border-color-light-gray bg-white px-3 text-base text-gray-900 outline-none transition focus:border-color-blue focus:ring-1 focus:ring-color-blue dark:bg-slate-900 dark:text-gray-100"
                />
              </label>

              <div className="overflow-hidden rounded-xl border border-gray-200 dark:border-slate-700">
                {filteredTypeDefinitions.length === 0 ? (
                  <p className="px-4 py-8 text-center text-gray-600 dark:text-gray-300">
                    {t('identity:crud.noEntityTypesMatch')}
                  </p>
                ) : (
                  <>
                    <div className="grid bg-gray-50 px-4 py-3 text-base font-semibold text-gray-900 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] dark:bg-slate-800/70 dark:text-gray-100">
                      <span>{t('identity:crud.entityTypeSearchLabel')}</span>
                      <span>
                        {t('identity:crud.associatedGroup')}
                      </span>
                    </div>
                    {visibleTypeDefinitions.map((type, typeIndex) => {
                    const selected = type.name === selectedTypeName
                    return (
                      <button
                        key={`${type.name}-${type.version}`}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setSelectedTypeName(type.name)}
                        className={`grid w-full gap-1 border-t border-gray-200 px-4 py-4 text-left transition hover:bg-blue-50/70 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center dark:border-slate-700 dark:hover:bg-slate-700/60 ${
                          selected
                            ? 'td-row-selected'
                            : typeIndex % 2 === 0
                              ? 'bg-white dark:bg-slate-900'
                              : 'bg-gray-50/80 dark:bg-slate-800/45'
                        }`}
                      >
                        <span className="text-base font-semibold text-gray-900 dark:text-gray-100">
                          {type.name}
                        </span>
                        <span className="text-base text-gray-600 dark:text-gray-300">
                          {type.associatedDomainName || '—'}
                        </span>
                      </button>
                    )
                    })}
                  </>
                )}
              </div>
            </div>
          )}
        </Panel>

        {selectedType && (
          <Panel noMaxWidth className="mx-auto w-full">
            <div className="mb-5 flex flex-wrap items-center gap-2 text-lg font-medium text-gray-700 dark:text-gray-200">
              <button
                type="button"
                onClick={() => setManagementTab('search')}
                className={`rounded-md px-3 py-1 transition-colors ${
                  managementTab === 'search'
                    ? 'bg-color-blue font-bold text-white shadow-sm'
                    : 'search-toggle-unselected bg-gray-200 text-gray-600 hover:bg-gray-300 dark:bg-slate-800 dark:text-gray-200 dark:hover:bg-slate-700'
                }`}
              >
                {t('identity:crud.searchTitle')}
              </button>
              <span>/</span>
              <button
                type="button"
                onClick={openCreateModal}
                disabled={!canCreateInstances}
                title={
                  !canCreateInstances
                    ? t('identity:crud.noCreatePermission')
                    : undefined
                }
                className={`rounded-md px-3 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  managementTab === 'add'
                    ? 'bg-color-blue font-bold text-white shadow-sm'
                    : 'search-toggle-unselected bg-gray-200 text-gray-600 hover:bg-gray-300 dark:bg-slate-800 dark:text-gray-200 dark:hover:bg-slate-700'
                }`}
              >
                {t('identity:crud.addEntity')}
              </button>
            </div>
            {managementTab === 'search' && <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto] lg:items-end">
                <input
                  id="identity-entity-instance-search"
                  type="search"
                  aria-label={t('identity:crud.searchPlaceholder')}
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      handleSearchClick()
                    }
                  }}
                  placeholder={t('identity:crud.searchInputPlaceholder')}
                  className="h-11 w-full rounded-lg border border-color-light-gray bg-white px-3 text-base text-gray-900 outline-none transition focus:border-color-blue focus:ring-1 focus:ring-color-blue dark:bg-slate-900 dark:text-gray-100"
                />
                <div className="flex flex-wrap justify-end gap-2">
                  <PrimaryButton
                    label={t('identity:crud.search')}
                    onClick={handleSearchClick}
                    icon={<MagnifyingGlassIcon className="mr-1 h-5 w-5" />}
                    loading={loadingInstances}
                    disabled={permissionLoadingOrDenied}
                    tooltip={
                      permissionLoadingOrDenied
                        ? t('identity:crud.noSearchPermission')
                        : undefined
                    }
                  />
                </div>
              </div>

              {!permissionsReady ? (
                <div className="py-10 text-center text-gray-500 dark:text-gray-300">
                  {t('identity:crud.checkingPermissions')}
                </div>
              ) : !canSearchInstances ? (
                <div className="rounded-2xl border border-dashed border-amber-300 bg-amber-50 p-8 text-center text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
                  {t('identity:crud.noSearchPermission')}
                </div>
              ) : loadingInstances ? (
                <div className="py-10 text-center text-gray-500 dark:text-gray-300">
                  {t('identity:crud.loadingInstances')}
                </div>
              ) : !hasSearchedInstances &&
                instances.length === 0 ? null : instances.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center dark:border-slate-700 dark:bg-slate-900">
                  <h3 className="td-section-title">
                    {t('identity:crud.noInstances')}
                  </h3>
                  <p className="mt-2 text-gray-600 dark:text-gray-300">
                    {t('identity:crud.noInstancesHint')}
                  </p>
                </div>
              ) : (
                <>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {!listsAllInstances && (
                    <button
                      type="button"
                      aria-pressed={relevanceActive}
                      disabled={relevanceActive || instancePageLoading}
                      onClick={() =>
                        loadInstancePage({
                          page: 0,
                          sort: { key: RELEVANCE_SORT_KEY, direction: 'desc' }
                        })
                      }
                      className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition ${
                        relevanceActive
                          ? 'border-color-blue bg-color-blue text-white'
                          : 'border-color-blue text-color-blue hover:bg-blue-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {t('search:sorting.relevance')}
                    </button>
                  )}
                  <EntityColumnSelector
                    columns={allColumns}
                    visibleColumns={visibleColumns}
                    onChange={setVisibleColumnPaths}
                  />
                </div>
                {relevanceActive && instancePaging?.numberOfMatchesExceedsSearchLimit && (
                  <p className="text-sm text-gray-600 dark:text-gray-300">
                    {t('search:sorting.partialRelevance', {
                      count: instancePaging.total
                    })}
                  </p>
                )}
                {instanceSortNotice && (
                  <p
                    role="status"
                    className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
                  >
                    {instanceSortNotice}
                  </p>
                )}
                <LoadingOverlay loading={instancePageLoading}>
                <div className="overflow-x-auto rounded-2xl border border-gray-200 dark:border-slate-700">
                  <table className="min-w-full divide-y divide-gray-200 text-left text-base dark:divide-slate-700">
                    <thead className="bg-gray-50 dark:bg-slate-900">
                      <tr className="text-gray-600 dark:text-gray-300">
                        <SortableHeader
                          label={t('identity:crud.identifier')}
                          sortKey={TRUSTDECK_ID_SORT_KEY}
                          sort={headerSort}
                          onSort={sortInstances}
                          disabled={instancePageLoading}
                          cellClassName="min-w-[18rem] px-4 py-3 font-semibold"
                        />
                        {visibleColumns.map((column) => (
                          <SortableHeader
                            key={column.path}
                            label={column.label || column.path}
                            sortKey={columnSortKey(column.path)}
                            sort={headerSort}
                            onSort={sortInstances}
                            disabled={instancePageLoading}
                            cellClassName="px-4 py-3 font-semibold"
                          />
                        ))}
                        <th className="w-56 px-4 py-3 text-right font-semibold">
                          {t('identity:crud.actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-slate-800">
                      {visibleInstances.map((instance, index) => {
                        const id =
                          entityId(instance) || `${selectedType.name}-${index}`
                        const expanded =
                          modalOpen &&
                          modalMode !== 'create' &&
                          entityId(selectedInstance) === id
                        const detailColumnCount = visibleColumns.length + 2

                        return (
                          <Fragment key={id}>
                            <tr
                              className={`transition hover:bg-gray-50 dark:hover:bg-slate-800 ${
                                expanded
                                  ? 'bg-blue-50/70 dark:bg-blue-950/20'
                                  : ''
                              }`}
                            >
                              <td className="min-w-[18rem] px-4 py-3 font-mono text-base text-gray-700 dark:text-gray-300">
                                <span className="block break-all">
                                  {id || '-'}
                                </span>
                              </td>
                              {visibleColumns.map((column) => (
                                <td
                                  key={`${id}-${column.path}`}
                                  className="px-4 py-3 text-gray-700 dark:text-gray-300"
                                >
                                  {formatValue(
                                    readDisplayValue(
                                      instance.data,
                                      column.path.split('.')
                                    )
                                  )}
                                </td>
                              ))}
                              <td className="px-4 py-3">
                                <div className="flex justify-end gap-2">
                                  <IconActionButton
                                    title={
                                      canReadInstances
                                        ? t('identity:crud.view')
                                        : t('identity:crud.noReadPermission')
                                    }
                                    onClick={() => openViewModal(instance)}
                                    disabled={!canReadInstances}
                                  >
                                    <EyeIcon className="h-5 w-5" />
                                  </IconActionButton>
                                  <IconActionButton
                                    title={
                                      canUpdateInstances
                                        ? t('identity:crud.edit')
                                        : t('identity:crud.noUpdatePermission')
                                    }
                                    onClick={() => openEditModal(instance)}
                                    disabled={!canUpdateInstances}
                                  >
                                    <PencilSquareIcon className="h-5 w-5" />
                                  </IconActionButton>
                                  <IconActionButton
                                    title={t('identity:crud.generatePseudonym')}
                                    onClick={() => generatePseudonymForEntity(instance)}
                                  >
                                    <FingerPrintIcon className="h-5 w-5" />
                                  </IconActionButton>
                                  <IconActionButton
                                    title={
                                      canDeleteInstances
                                        ? t('identity:crud.delete')
                                        : t('identity:crud.noDeletePermission')
                                    }
                                    onClick={() => {
                                      setSelectedInstance(instance)
                                      setDeleteConfirmOpen(true)
                                    }}
                                    disabled={!canDeleteInstances}
                                    variant="danger"
                                  >
                                    <TrashIcon className="h-5 w-5" />
                                  </IconActionButton>
                                </div>
                              </td>
                            </tr>

                            {expanded && (
                              <tr className="border-t border-blue-100 bg-blue-50/30 dark:border-blue-950 dark:bg-slate-900/80">
                                <td colSpan={detailColumnCount} className="p-0">
                                  <div className="space-y-5 px-5 py-6">
                                     <div className="flex flex-wrap items-start justify-between gap-3">
                                       <div>
                                         <h3 className="td-panel-title !mb-0">
                                           {linkedPseudonym
                                             ? t('search:pseudonymView')
                                             : modalTitle}
                                         </h3>
                                         <p className="td-section-subtitle mt-1">
                                           {linkedPseudonym
                                             ? linkedPseudonym.psn
                                             : modalMode === 'edit'
                                               ? t('identity:crud.editInlineDescription')
                                               : t('identity:crud.viewInlineDescription')}
                                         </p>
                                       </div>
                                       <div className="flex gap-2">
                                         {linkedPseudonym && (
                                           <PrimaryOutlinedButton
                                             label={t('search:backToEntityDetails')}
                                             onClick={() => {
                                               setLinkedPseudonym(null)
                                               setLinkedPseudonymDomain('')
                                             }}
                                           />
                                         )}
                                         <button
                                           type="button"
                                           title={t('identity:crud.close')}
                                           aria-label={t('identity:crud.close')}
                                           onClick={closeModal}
                                           className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 text-gray-600 transition hover:bg-gray-100 dark:border-slate-700 dark:text-gray-200 dark:hover:bg-slate-800"
                                         >
                                           <XMarkIcon className="h-5 w-5" />
                                         </button>
                                       </div>
                                     </div>

                                     {linkedPseudonym ? (
                                       <InlinePseudonymDetail
                                         embedded
                                         pseudonym={linkedPseudonym}
                                         fallbackDomain={linkedPseudonymDomain}
                                         initialEditMode={false}
                                         onClose={() => {
                                           setLinkedPseudonym(null)
                                           setLinkedPseudonymDomain('')
                                         }}
                                         onUpdated={(
                                           previousDomain,
                                           previousPseudonym,
                                           updatedPseudonym
                                         ) => {
                                           const normalized = {
                                             ...updatedPseudonym,
                                             domainName:
                                               updatedPseudonym.domainName ||
                                               previousDomain
                                           }
                                           setSelectedInstance((current) =>
                                             current
                                               ? {
                                                   ...current,
                                                   links: updateLinkedPseudonym(
                                                     current.links,
                                                     previousDomain,
                                                     previousPseudonym,
                                                     normalized.domainName,
                                                     normalized.psn
                                                   )
                                                 }
                                               : current
                                           )
                                           setLinkedPseudonym(normalized)
                                           setLinkedPseudonymDomain(
                                             normalized.domainName
                                           )
                                         }}
                                         onDeleted={(
                                           domainName,
                                           pseudonymValue
                                         ) => {
                                           setSelectedInstance((current) =>
                                             current
                                               ? {
                                                   ...current,
                                                   links: removeLinkedPseudonym(
                                                     current.links,
                                                     domainName,
                                                     pseudonymValue
                                                   )
                                                 }
                                               : current
                                           )
                                           setLinkedPseudonym(null)
                                           setLinkedPseudonymDomain('')
                                         }}
                                       />
                                     ) : selectedSchemaAttributes.length > 0 ? (
                                       <DynamicEntity
                                        entity={{
                                          ...(selectedInstance ?? {}),
                                          data: formData,
                                          entityTypeName: selectedTypeName,
                                          type: selectedTypeName,
                                          trustdeckID:
                                            entityId(selectedInstance) || ''
                                        }}
                                        schemaAttributes={selectedSchemaAttributes}
                                        editMode={modalMode === 'edit'}
                                        formData={formData}
                                         onFieldChange={handleFieldChange}
                                         showIdentifierPanel
                                         onLinkedPseudonymSelect={
                                           openLinkedPseudonym
                                         }
                                       />
                                    ) : (
                                      <p className="rounded-lg border border-dashed border-gray-300 p-4 text-gray-600 dark:border-slate-700 dark:text-gray-300">
                                        {t('search:noEntitySchema')}
                                      </p>
                                    )}

                                     {!linkedPseudonym && (
                                       <div className="flex flex-wrap justify-end gap-2 border-t border-gray-200 pt-5 dark:border-slate-700">
                                      {modalMode === 'view' &&
                                        selectedInstance && (
                                          <PrimaryButton
                                            label={t('identity:crud.edit')}
                                            onClick={() =>
                                              openEditModal(selectedInstance)
                                            }
                                            disabled={!canUpdateInstances}
                                            tooltip={
                                              !canUpdateInstances
                                                ? t(
                                                    'identity:crud.noUpdatePermission'
                                                  )
                                                : undefined
                                            }
                                            icon={
                                              <PencilSquareIcon className="mr-1 h-5 w-5" />
                                            }
                                          />
                                        )}
                                      {modalMode === 'edit' && (
                                        <PrimaryButton
                                          label={t('identity:crud.save')}
                                          onClick={handleSave}
                                          loading={saving}
                                          disabled={
                                            !selectedTypeName ||
                                            selectedSchemaAttributes.length ===
                                              0 ||
                                            !canUpdateInstances
                                          }
                                          icon={
                                            <CheckIcon className="mr-1 h-5 w-5" />
                                          }
                                        />
                                      )}
                                       {modalMode === 'edit' ? (
                                         <SecondaryOutlinedButton
                                           label={t('identity:crud.cancel')}
                                           onClick={
                                             selectedInstance
                                               ? () => openViewModal(selectedInstance)
                                               : closeModal
                                           }
                                           icon={<XMarkIcon className="mr-1 h-5 w-5" />}
                                           disabled={saving}
                                         />
                                       ) : (
                                         <IconActionButton
                                           title={t('identity:crud.close')}
                                           onClick={closeModal}
                                           disabled={saving}
                                         >
                                           <XMarkIcon className="h-6 w-6" />
                                         </IconActionButton>
                                       )}
                                       </div>
                                     )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                </LoadingOverlay>
                </>
              )}

              {instancePaging &&
                (instancePaging.total > 0 || instancePaging.page > 0) && (
                  <Pagination
                    className="!px-0"
                    page={instancePaging.page}
                    pageCount={Math.max(
                      1,
                      Math.ceil(instancePaging.total / instancePaging.pageSize)
                    )}
                    morePagesExist={instancePaging.numberOfMatchesExceedsSearchLimit}
                    onPageChange={(page) => loadInstancePage({ page })}
                    pageSize={instancePaging.pageSize}
                    pageSizeOptions={[5, 10, 20, 50, 100]}
                    onPageSizeChange={(pageSize) =>
                      loadInstancePage({ page: 0, pageSize })
                    }
                    alwaysShowPageSize
                    disabled={instancePageLoading}
                  />
                )}
            </div>}

        {managementTab === 'add' && modalOpen && modalMode === 'create' && (
          <div ref={createPanelRef}>
            <Panel noMaxWidth className="mx-auto w-full" title={modalTitle}>
              <div className="flex flex-col gap-4">
                {linkageCandidates.length > 0 ? (
                  <RecordLinkageCandidateReview
                    candidates={linkageCandidates}
                    originalData={linkageOriginalData}
                    schemaAttributes={selectedSchemaAttributes}
                    canCreateOriginal={canCreateInstances}
                    resolving={saving}
                    onUseCandidate={handleUseLinkageCandidate}
                    onCreateOriginal={handleCreateOriginalAfterReview}
                    onMergeCandidate={handleMergeLinkageCandidate}
                    onBackToOriginal={() => {
                      setLinkageCandidates([])
                      setLinkageOriginalData({})
                    }}
                  />
                ) : selectedSchemaAttributes.length > 0 ? (
                  <DynamicEntity
                    entity={{
                      data: formData,
                      entityTypeName: selectedTypeName,
                      type: selectedTypeName,
                      trustdeckID: ''
                    }}
                    schemaAttributes={selectedSchemaAttributes}
                    editMode
                    formData={formData}
                    onFieldChange={handleFieldChange}
                    showIdentifierPanel={false}
                    plainAttributes
                  />
                ) : (
                  <p className="rounded-lg border border-dashed border-gray-300 p-4 text-gray-600 dark:border-slate-700 dark:text-gray-300">
                    {t('search:noEntitySchema')}
                  </p>
                )}

                {linkageCandidates.length === 0 && (
                  <div className="flex w-full flex-wrap justify-center gap-3 border-t border-gray-200 pt-5 dark:border-slate-700">
                    <PrimaryButton
                      label={t('identity:crud.create')}
                      onClick={handleSave}
                      loading={saving}
                      disabled={
                        !selectedTypeName ||
                        selectedSchemaAttributes.length === 0 ||
                        !canCreateInstances
                      }
                      icon={<CheckIcon className="mr-1 h-5 w-5" />}
                    />
                    <SecondaryOutlinedButton
                      label={t('identity:crud.cancel')}
                      onClick={closeModal}
                      icon={<XMarkIcon className="mr-1 h-5 w-5" />}
                      disabled={saving}
                    />
                  </div>
                )}
              </div>
            </Panel>
          </div>
        )}
          </Panel>
        )}
      </div>


      <Dialog
        visible={deleteConfirmOpen}
        onHide={() => setDeleteConfirmOpen(false)}
        header={t('identity:crud.confirmDeleteTitle')}
        closable
        dismissableMask={!deleting}
        style={{ width: '520px', maxWidth: '95vw' }}
      >
        <div className="flex flex-col gap-4">
          <p>{t('identity:crud.confirmDeleteText')}</p>
          <div className="flex justify-end gap-2">
            <SecondaryOutlinedButton
              label={t('identity:crud.cancel')}
              onClick={() => setDeleteConfirmOpen(false)}
              disabled={deleting}
            />
            <SecondaryButton
              label={t('identity:crud.delete')}
              onClick={handleDelete}
              loading={deleting}
            />
          </div>
        </div>
      </Dialog>
    </div>
  )
}
