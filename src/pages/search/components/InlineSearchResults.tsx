import { Fragment, useEffect, useMemo, useState } from 'react'
import { Dialog } from 'primereact/dialog'
import {
  EyeIcon,
  FingerPrintIcon,
  PencilSquareIcon,
  TrashIcon
} from '@heroicons/react/24/outline'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import Panel from '../../../core/components/common/Panel'
import IconActionButton from '../../../core/components/common/IconActionButton'
import SharedPagination from '../../../core/components/common/Pagination'
import LoadingOverlay from '../../../core/components/common/LoadingOverlay'
import SortableHeader from '../../../core/components/common/SortableHeader'
import EntityColumnSelector from './EntityColumnSelector'
import {
  collectEntityColumns,
  columnSortKey,
  RELEVANCE_SORT_KEY,
  TRUSTDECK_ID_SORT_KEY,
  useVisibleEntityColumns,
  type EntityColumn
} from '../utils/entityColumns'
import { SortNeedsNarrowerSearchError } from '../services/EntityPageService'
import {
  compareCellValues,
  nextSort,
  type SortState
} from '../../../core/utils/sorting'
import PrimaryButton from '../../../core/components/form/buttons/PrimaryButton'
import SecondaryOutlinedButton from '../../../core/components/form/buttons/SecondaryOutlinedButton'
import TrustDeck, {
  type PseudonymSortKey
} from '../../../core/services/TrustDeck'
import { canCurrentUserUseEntityTypeAction } from '../../../core/services/PermissionCache'
import useProjectStore from '../../../core/stores/ProjectStore'
import useToastStore from '../../../core/stores/ToastStore'
import type { Pseudonym } from '../../../core/types/Pseudonym'
import useSearchResultsStore from '../stores/SearchResultsStore'
import usePseudonymStore, {
  findSelectedPseudonym
} from '../stores/PseudonymSearchResults'
import {
  formatDisplayValue,
  readDisplayValue
} from '../utils/entityDisplay'
import InlineEntityDetail from './InlineEntityDetail'
import InlinePseudonymDetail from './InlinePseudonymDetail'
import useProjectReadOnly from '../../../core/hooks/useProjectReadOnly'

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50, 100] as const

function resolveTrustDeckId(result: any): string {
  return String(
    result?.trustdeckID ??
      result?.trustdeckId ??
      result?.trustDeckId ??
      result?.data?.trustdeckID ??
      result?.data?.trustdeckId ??
      result?.data?.trustDeckId ??
      result?.id ??
      ''
  )
}

function Pagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  alwaysShowPageSize = false,
  offerAllPageSizes = false
}: {
  total: number
  page: number
  pageSize: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  alwaysShowPageSize?: boolean
  offerAllPageSizes?: boolean
}) {
  const pageSizeOptions = offerAllPageSizes
    ? PAGE_SIZE_OPTIONS
    : PAGE_SIZE_OPTIONS.filter((option) => option === 10 || option <= total)

  return (
    <SharedPagination
      page={page}
      pageCount={Math.ceil(total / pageSize)}
      onPageChange={onPageChange}
      pageSize={pageSize}
      pageSizeOptions={pageSizeOptions}
      onPageSizeChange={
        alwaysShowPageSize || pageSizeOptions.length > 1
          ? onPageSizeChange
          : undefined
      }
      alwaysShowPageSize={alwaysShowPageSize}
    />
  )
}

const DEFAULT_ENTITY_SORT: SortState = {
  key: TRUSTDECK_ID_SORT_KEY,
  direction: 'asc'
}

/** A shown attribute column with its path split for reading values. */
type ShownColumn = EntityColumn & { segments: string[] }

export function InlineEntityResults({
  entityTypeName
}: {
  entityTypeName: string
}) {
  const { t, i18n } = useTranslation('search')
  const showToast = useToastStore((state) => state.show)
  const navigate = useNavigate()
  const readOnly = useProjectReadOnly()
  const selectedProject = useProjectStore((state) => state.selectedProject)
  const entityAttributes = useProjectStore((state) => state.entityAttributes)
  const {
    results,
    hasSearched,
    setResults,
    removeResult,
    paging,
    loadPage,
    loadingPage
  } = useSearchResultsStore()
  const [pendingDelete, setPendingDelete] = useState<any | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(5)
  const [selectedIdentifier, setSelectedIdentifier] = useState('')
  const [selectedEditMode, setSelectedEditMode] = useState(false)

  const schemaAttributes = useMemo(
    () =>
      entityAttributes.find(
        (definition) =>
          definition.name?.toLowerCase() === entityTypeName.toLowerCase()
      )?.typeDefinition?.attributes ?? [],
    [entityAttributes, entityTypeName]
  )

  const allColumns = useMemo(
    () => collectEntityColumns(schemaAttributes, i18n.language),
    [i18n.language, schemaAttributes]
  )
  const [visibleColumns, setVisibleColumnPaths] = useVisibleEntityColumns(
    selectedProject?.abbreviation ?? '',
    entityTypeName,
    allColumns
  )
  const shownColumns: ShownColumn[] = visibleColumns.map((column) => ({
    ...column,
    segments: column.path.split('.')
  }))

  const selectedEntity = useMemo(
    () =>
      results.find(
        (result) => resolveTrustDeckId(result) === selectedIdentifier
      ),
    [results, selectedIdentifier]
  )

  // Backend searches arrive sorted and paged. Results of older backends are sorted here,
  // comparing raw values, so that ISO dates and numbers sort correctly.
  const [chosenLocalSort, setLocalSort] = useState<SortState>(
    DEFAULT_ENTITY_SORT
  )
  // A notice when the backend refused an order, e.g. for too many matches
  const [sortNotice, setSortNotice] = useState('')
  const listsAll = paging ? paging.query.trim() === '*' : true
  const relevanceActive =
    Boolean(paging) &&
    !listsAll &&
    (!paging?.sort || paging.sort.key === RELEVANCE_SORT_KEY)
  const localSortColumn = shownColumns.find(
    (column) => columnSortKey(column.path) === chosenLocalSort.key
  )
  const localSort =
    localSortColumn || chosenLocalSort.key === TRUSTDECK_ID_SORT_KEY
      ? chosenLocalSort
      : DEFAULT_ENTITY_SORT
  // The headers show the order; relevance and the default listing order have no column
  const headerSort: SortState | null = paging
    ? paging.sort && paging.sort.key !== RELEVANCE_SORT_KEY
      ? paging.sort
      : null
    : localSort

  const sortedResults = useMemo(() => {
    if (paging) return results
    const value = (result: any) => {
      if (!localSortColumn) return resolveTrustDeckId(result)
      const raw = readDisplayValue(result?.data ?? {}, localSortColumn.segments)
      return raw !== null && typeof raw === 'object'
        ? formatDisplayValue(raw)
        : raw
    }
    return [...results].sort((left, right) =>
      compareCellValues(value(left), value(right), localSort.direction)
    )
  }, [localSort.direction, localSortColumn, paging, results])

  const loadEntityPage = (
    nextPage: number,
    options: { pageSize?: number; sort?: SortState | null; column?: string } = {}
  ) => {
    if (!paging) return
    setSortNotice('')
    setSelectedIdentifier('')
    loadPage({
      entityTypeName: paging.entityTypeName,
      projectAbbreviation: paging.projectAbbreviation,
      query: paging.query,
      page: nextPage,
      pageSize: options.pageSize,
      sort: options.sort
    }).catch((error) => {
      if (error instanceof SortNeedsNarrowerSearchError) {
        setSortNotice(
          t('sorting.narrowSearch', {
            count: paging.total,
            column: options.column ?? ''
          })
        )
        return
      }
      console.error('Failed to load a page of entities', error)
      showToast({
        severity: 'error',
        summary: t('results'),
        detail: t('entitySearchFailed'),
        life: 4500
      })
    })
  }

  const sortEntities = (key: string) => {
    if (!paging) {
      setLocalSort(nextSort(localSort, key))
      setPage(0)
      return
    }
    const column = shownColumns.find(
      (candidate) => columnSortKey(candidate.path) === key
    )
    loadEntityPage(0, {
      sort: nextSort(headerSort, key),
      column: column?.label || column?.path || t('trustDeckId')
    })
  }

  useEffect(() => {
    setPage(0)
    setSelectedIdentifier('')
  }, [entityTypeName])

  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(results.length / pageSize) - 1)
    if (page > maxPage) setPage(maxPage)
  }, [page, pageSize, results.length])

  if (!hasSearched) return null

  if (selectedEntity) {
    return (
      <InlineEntityDetail
        entity={selectedEntity}
        entityTypeName={entityTypeName}
        initialEditMode={selectedEditMode}
        onClose={() => setSelectedIdentifier('')}
        onUpdated={(updatedEntity) => {
          setSelectedEditMode(false)
          setResults(
            results.map((result) =>
              resolveTrustDeckId(result) === selectedIdentifier
                ? updatedEntity
                : result
            ),
            entityTypeName
          )
        }}
        onDeleted={(identifier) => {
          removeResult(identifier)
          setSelectedIdentifier('')
        }}
      />
    )
  }

  const openResult = (result: any, edit: boolean) => {
    const identifier = resolveTrustDeckId(result)
    if (!identifier) return
    setSelectedEditMode(edit && !readOnly)
    setSelectedIdentifier(identifier)
  }

  const generatePseudonymForEntity = (result: any) => {
    const identifier = resolveTrustDeckId(result)
    if (!identifier) return
    navigate('/pseudonyms', {
      state: {
        entity: {
          identifier,
          identifierType: 'TrustDeckID',
          entityTypeName,
          displayName: identifier
        }
      }
    })
  }

  const deleteResult = async () => {
    const identifier = resolveTrustDeckId(pendingDelete)
    if (!identifier || !entityTypeName) return
    if (
      !(await canCurrentUserUseEntityTypeAction(
        selectedProject?.abbreviation,
        entityTypeName,
        'entity:delete'
      ))
    ) {
      return
    }

    setDeleting(true)
    try {
      await TrustDeck.instance().deleteEntity(
        entityTypeName,
        identifier,
        selectedProject?.abbreviation
      )
      removeResult(identifier)
      setPendingDelete(null)
      showToast({
        severity: 'success',
        summary: t('deleteEntity'),
        detail: t('deleteSuccess'),
        life: 3000
      })
    } catch (error) {
      console.error('Failed to delete entity search result', error)
      showToast({
        severity: 'error',
        summary: t('deleteEntity'),
        detail: error instanceof Error ? error.message : t('deleteFailed'),
        life: 4500
      })
    } finally {
      setDeleting(false)
    }
  }

  const shownPageSize = paging ? paging.pageSize : pageSize
  const pageStart = (paging ? paging.page : page) * shownPageSize
  const pageResults = paging
    ? sortedResults
    : sortedResults.slice(pageStart, pageStart + pageSize)
  const entityPageCount = paging
    ? Math.ceil(paging.total / paging.pageSize)
    : Math.ceil(results.length / pageSize)
  const entityFillerRows =
    entityPageCount > 1 ? Math.max(0, shownPageSize - pageResults.length) : 0
  const entityColumnCount = (shownColumns.length || 1) + 3

  return (
    <>
      <Panel className="mt-6 !w-full !p-0 !shadow-none overflow-hidden">
        <div className="border-b border-gray-200 px-5 py-4 dark:border-slate-700">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="td-panel-title">{t('results')}</h3>
              <p className="td-section-subtitle mt-1">
                {t('entityResultsDescription', {
                  count: paging ? paging.total : results.length
                })}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {paging && !listsAll && (
                <button
                  type="button"
                  aria-pressed={relevanceActive}
                  disabled={relevanceActive || loadingPage}
                  onClick={() =>
                    loadEntityPage(0, {
                      sort: { key: RELEVANCE_SORT_KEY, direction: 'desc' }
                    })
                  }
                  className={`rounded-lg border px-3 py-1.5 text-sm font-semibold transition ${
                    relevanceActive
                      ? 'border-color-blue bg-color-blue text-white'
                      : 'border-color-blue text-color-blue hover:bg-blue-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {t('sorting.relevance')}
                </button>
              )}
              <EntityColumnSelector
                columns={allColumns}
                visibleColumns={visibleColumns}
                onChange={setVisibleColumnPaths}
              />
            </div>
          </div>
          {relevanceActive && paging?.numberOfMatchesExceedsSearchLimit && (
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">
              {t('sorting.partialRelevance', { count: paging.total })}
            </p>
          )}
          {sortNotice && (
            <p
              role="status"
              className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
            >
              {sortNotice}
            </p>
          )}
        </div>

        {results.length === 0 ? (
          <p className="px-5 py-8 text-center text-lg text-gray-600 dark:text-gray-300">
            {t('noResults')}
          </p>
        ) : (
          <LoadingOverlay loading={loadingPage}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] table-fixed border-collapse text-left">
            <thead className="bg-gray-50 dark:bg-slate-800/70">
              <tr>
                <th className="w-20 px-4 py-3 text-center text-base font-semibold">
                  {t('resultNumber')}
                </th>
                <SortableHeader
                  label={t('trustDeckId')}
                  sortKey={TRUSTDECK_ID_SORT_KEY}
                  sort={headerSort}
                  onSort={sortEntities}
                  disabled={loadingPage}
                  cellClassName="w-[25%] px-5 py-3 text-base font-semibold"
                />
                {shownColumns.map((column) => (
                  <SortableHeader
                    key={column.path}
                    label={column.label || column.path}
                    sortKey={columnSortKey(column.path)}
                    sort={headerSort}
                    onSort={sortEntities}
                    disabled={loadingPage}
                    cellClassName="px-4 py-3 text-base font-semibold"
                  />
                ))}
                {shownColumns.length === 0 && (
                  <th className="px-4 py-3 text-base font-semibold">
                    {t('entitySummary')}
                  </th>
                )}
                <th className="w-60 px-5 py-3 text-right text-base font-semibold">
                  {t('actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {pageResults.map((result, resultIndex) => {
                const identifier = resolveTrustDeckId(result)
                const data = result?.data ?? {}
                return (
                  <tr
                    key={identifier}
                    className={`border-t border-gray-200 align-middle transition hover:bg-blue-50/70 dark:border-slate-700 dark:hover:bg-slate-700/60 ${
                      resultIndex % 2 === 0
                        ? 'bg-white dark:bg-slate-900'
                        : 'bg-gray-50/80 dark:bg-slate-800/45'
                    }`}
                  >
                    <td className="px-4 py-4 text-center text-base text-gray-600 dark:text-gray-300">
                      {pageStart + resultIndex + 1}
                    </td>
                    <td className="break-all px-5 py-4 font-mono text-base">
                      {identifier || '—'}
                    </td>
                    {shownColumns.map((column) => (
                      <td
                        key={`${identifier}-${column.path}`}
                        className="break-words px-4 py-4 text-base"
                      >
                        {formatDisplayValue(
                          readDisplayValue(data, column.segments)
                        )}
                      </td>
                    ))}
                    {shownColumns.length === 0 && (
                      <td className="px-4 py-4 text-base text-gray-500">—</td>
                    )}
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <IconActionButton
                          title={t('view')}
                          onClick={() => openResult(result, false)}
                        >
                          <EyeIcon className="h-5 w-5" />
                        </IconActionButton>
                        <IconActionButton
                          title={readOnly ? t('common:readOnly.unavailable') : t('edit')}
                          disabled={readOnly}
                          onClick={() => openResult(result, true)}
                        >
                          <PencilSquareIcon className="h-5 w-5" />
                        </IconActionButton>
                        <IconActionButton
                          title={readOnly ? t('common:readOnly.unavailable') : t('identity:crud.generatePseudonym')}
                          disabled={readOnly}
                          onClick={() => generatePseudonymForEntity(result)}
                        >
                          <FingerPrintIcon className="h-5 w-5" />
                        </IconActionButton>
                        <IconActionButton
                          title={readOnly ? t('common:readOnly.unavailable') : t('delete')}
                          disabled={readOnly}
                          variant="danger"
                          onClick={() => setPendingDelete(result)}
                        >
                          <TrashIcon className="h-5 w-5" />
                        </IconActionButton>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {Array.from({ length: entityFillerRows }, (_, fillerIndex) => (
                <tr
                  key={`entity-filler-${fillerIndex}`}
                  aria-hidden="true"
                  className={`h-[73px] border-t border-gray-200 dark:border-slate-700 ${
                    (pageResults.length + fillerIndex) % 2 === 0
                      ? 'bg-white dark:bg-slate-900'
                      : 'bg-gray-50/80 dark:bg-slate-800/45'
                  }`}
                >
                  <td colSpan={entityColumnCount}>&nbsp;</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          </LoadingOverlay>
        )}
      </Panel>

      {paging && (paging.total > 0 || paging.page > 0) && (
        <div className="w-full">
          <SharedPagination
            page={paging.page}
            pageCount={Math.max(1, entityPageCount)}
            morePagesExist={paging.numberOfMatchesExceedsSearchLimit}
            onPageChange={(nextPage) => loadEntityPage(nextPage)}
            pageSize={paging.pageSize}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            onPageSizeChange={(nextPageSize) =>
              loadEntityPage(0, { pageSize: nextPageSize })
            }
            alwaysShowPageSize
            disabled={loadingPage}
          />
        </div>
      )}

      {!paging && results.length > 0 && (
        <div className="w-full">
          <Pagination
            total={results.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            alwaysShowPageSize
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(0)
            }}
          />
        </div>
      )}

      <Dialog
        visible={Boolean(pendingDelete)}
        onHide={() => setPendingDelete(null)}
        header={t('confirmDeleteTitle')}
        className="w-full max-w-lg"
        dismissableMask={!deleting}
      >
        <div className="space-y-4">
          <p>{t('confirmDeleteEntity')}</p>
          <div className="flex justify-end gap-2">
            <SecondaryOutlinedButton
              label={t('cancel')}
              onClick={() => setPendingDelete(null)}
              disabled={deleting}
            />
            <PrimaryButton
              label={t('delete')}
              onClick={deleteResult}
              loading={deleting}
              className="bg-color-coral border-color-coral hover:bg-color-coral/80"
            />
          </div>
        </div>
      </Dialog>
    </>
  )
}

export function InlinePseudonymResults({
  fallbackDomain
}: {
  fallbackDomain: string
}) {
  const { t } = useTranslation('search')
  const navigate = useNavigate()
  const showToast = useToastStore((state) => state.show)
  const readOnly = useProjectReadOnly()
  const {
    results,
    hasSearched,
    setResults,
    setPseudonymValue,
    selectedResult,
    selectResult,
    clearSelectedResult,
    removeResult,
    paging,
    loadPage,
    loadingPage
  } = usePseudonymStore()
  const [pendingDelete, setPendingDelete] = useState<Pseudonym | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(5)
  const selectedPseudonym = useMemo(
    () => findSelectedPseudonym(results, selectedResult, fallbackDomain),
    [fallbackDomain, results, selectedResult]
  )

  // Results of a backend search arrive sorted; other results are sorted here. Both start
  // ordered by pseudonym, which the header therefore shows as sorted.
  const [localSort, setLocalSort] =
    useState<SortState<PseudonymSortKey> | null>(null)
  const pseudonymSort: SortState<PseudonymSortKey> = (paging
    ? paging.sort
    : localSort) ?? { key: 'pseudonym', direction: 'asc' }

  const sortedResults = useMemo(() => {
    if (paging) return results
    const value = (entry: Pseudonym) =>
      pseudonymSort.key === 'pseudonym'
        ? entry.psn
        : pseudonymSort.key === 'identifier'
          ? entry.identifierItem?.identifier
          : entry.identifierItem?.idType
    return [...results].sort((left, right) =>
      compareCellValues(value(left), value(right), pseudonymSort.direction)
    )
  }, [paging, pseudonymSort.direction, pseudonymSort.key, results])

  const sortPseudonyms = (key: PseudonymSortKey) => {
    const next = nextSort(pseudonymSort, key)
    if (!paging) {
      setLocalSort(next)
      setPage(0)
      return
    }
    clearSelectedResult()
    loadPage(paging.domainName, paging.query, 0, undefined, next).catch(
      (error) => {
        console.error('Failed to sort the pseudonyms', error)
        showToast({
          severity: 'error',
          summary: t('pseudonym.title'),
          detail: t('pseudonym.searchFailed'),
          life: 4500
        })
      }
    )
  }

  useEffect(() => {
    const maxPage = Math.max(0, Math.ceil(results.length / pageSize) - 1)
    if (page > maxPage) setPage(maxPage)
  }, [page, pageSize, results.length])

  if (!hasSearched) return null

  const openResult = (result: Pseudonym, edit: boolean) => {
    setPseudonymValue(result)
    selectResult(result.domainName || fallbackDomain, result.psn, edit && !readOnly)
  }

  const generateSecondaryPseudonym = (result: Pseudonym) => {
    navigate('/pseudonyms', {
      state: {
        secondaryPseudonym: {
          domainName: result.domainName || fallbackDomain,
          psn: result.psn
        }
      }
    })
  }

  const deleteResult = async () => {
    if (!pendingDelete) return
    const domain = pendingDelete.domainName || fallbackDomain
    setDeleting(true)
    try {
      await TrustDeck.instance().deletePseudonym(domain, {
        psn: pendingDelete.psn
      })
      removeResult(domain, pendingDelete.psn)
      setPendingDelete(null)
      showToast({
        severity: 'success',
        summary: t('pseudonym.title'),
        detail: t('pseudonym.deleteSuccess'),
        life: 3000
      })
    } catch (error) {
      console.error('Failed to delete pseudonym search result', error)
      showToast({
        severity: 'error',
        summary: t('pseudonym.title'),
        detail:
          error instanceof Error ? error.message : t('pseudonym.deleteFailed'),
        life: 4500
      })
    } finally {
      setDeleting(false)
    }
  }

  // Backend searches deliver one page at a time; other results are paged here
  const shownPage = paging ? paging.page : page
  const shownPageSize = paging ? paging.pageSize : pageSize
  const pageStart = shownPage * shownPageSize
  const pageResults = paging
    ? sortedResults
    : sortedResults.slice(pageStart, pageStart + pageSize)

  const loadOtherPage = (nextPage: number, nextPageSize?: number) => {
    if (!paging) return
    clearSelectedResult()
    loadPage(paging.domainName, paging.query, nextPage, nextPageSize).catch(
      (error) => {
        console.error('Failed to load a page of pseudonyms', error)
        showToast({
          severity: 'error',
          summary: t('pseudonym.title'),
          detail: t('pseudonym.searchFailed'),
          life: 4500
        })
      }
    )
  }
  const pseudonymPageCount = paging
    ? Math.ceil(paging.total / paging.pageSize)
    : Math.ceil(results.length / pageSize)
  const pseudonymFillerRows =
    pseudonymPageCount > 1
      ? Math.max(0, shownPageSize - pageResults.length)
      : 0

  return (
    <>
      <Panel className="mt-6 !w-full !p-0 !shadow-none overflow-hidden">
        {results.length === 0 ? (
          <p className="px-5 py-8 text-center text-lg text-gray-600 dark:text-gray-300">
            {t('noResults')}
          </p>
        ) : (
          <LoadingOverlay loading={loadingPage}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left">
            <thead className="bg-gray-50 dark:bg-slate-800/70">
              <tr>
                <th className="w-20 whitespace-nowrap px-4 py-3 text-center text-base font-semibold">
                  {t('resultNumber')}
                </th>
                <SortableHeader
                  label={t('pseudonym.value')}
                  sortKey="pseudonym"
                  sort={pseudonymSort}
                  onSort={sortPseudonyms}
                  disabled={loadingPage}
                  cellClassName="min-w-56 whitespace-nowrap px-5 py-3 text-base font-semibold"
                />
                <SortableHeader
                  label={t('pseudonym.id')}
                  sortKey="identifier"
                  sort={pseudonymSort}
                  onSort={sortPseudonyms}
                  disabled={loadingPage}
                  cellClassName="min-w-48 whitespace-nowrap px-5 py-3 text-base font-semibold"
                />
                <SortableHeader
                  label={t('pseudonym.idType')}
                  sortKey="idType"
                  sort={pseudonymSort}
                  onSort={sortPseudonyms}
                  disabled={loadingPage}
                  cellClassName="min-w-32 whitespace-nowrap px-5 py-3 text-base font-semibold"
                />
                <th className="min-w-48 whitespace-nowrap px-5 py-3 text-base font-semibold">
                  {t('pseudonym.group')}
                </th>
                <th className="w-60 whitespace-nowrap px-5 py-3 text-right text-base font-semibold">
                  {t('actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {pageResults.map((result, resultIndex) => {
                const domain = result.domainName || fallbackDomain
                const expanded = selectedPseudonym === result
                return (
                  <Fragment key={`${domain}:${result.psn}`}>
                    <tr
                    className={`border-t border-gray-200 align-middle transition hover:bg-blue-50/70 dark:border-slate-700 dark:hover:bg-slate-700/60 ${
                      expanded
                        ? 'bg-blue-50/70 dark:bg-blue-950/20'
                        : resultIndex % 2 === 0
                        ? 'bg-white dark:bg-slate-900'
                        : 'bg-gray-50/80 dark:bg-slate-800/45'
                    }`}
                  >
                    <td className="px-4 py-4 text-center text-base text-gray-600 dark:text-gray-300">
                      {pageStart + resultIndex + 1}
                    </td>
                    <td className="break-all px-5 py-4 font-mono text-base">
                      {result.psn || '—'}
                    </td>
                    <td className="break-all px-5 py-4 text-base">
                      {result.identifierItem?.identifier || '—'}
                    </td>
                    <td className="px-5 py-4 text-base">
                      {result.identifierItem?.idType || '—'}
                    </td>
                    <td className="px-5 py-4 text-base">{domain || '—'}</td>
                    <td className="px-5 py-4">
                      <div className="flex justify-end gap-2">
                        <IconActionButton
                          title={t('view')}
                          onClick={() => openResult(result, false)}
                        >
                          <EyeIcon className="h-5 w-5" />
                        </IconActionButton>
                        <IconActionButton
                          title={readOnly ? t('common:readOnly.unavailable') : t('edit')}
                          disabled={readOnly}
                          onClick={() => openResult(result, true)}
                        >
                          <PencilSquareIcon className="h-5 w-5" />
                        </IconActionButton>
                        <IconActionButton
                          title={readOnly ? t('common:readOnly.unavailable') : t('pseudonyms:management.secondaryTitle')}
                          disabled={readOnly}
                          onClick={() => generateSecondaryPseudonym(result)}
                        >
                          <FingerPrintIcon className="h-5 w-5" />
                        </IconActionButton>
                        <IconActionButton
                          title={readOnly ? t('common:readOnly.unavailable') : t('delete')}
                          disabled={readOnly}
                          variant="danger"
                          onClick={() => setPendingDelete(result)}
                        >
                          <TrashIcon className="h-5 w-5" />
                        </IconActionButton>
                      </div>
                    </td>
                    </tr>
                    {expanded && (
                      <tr className="border-t border-blue-100 bg-blue-50/30 dark:border-blue-950 dark:bg-slate-900/80">
                        <td colSpan={6} className="p-0">
                          <div className="px-5 py-6">
                            <InlinePseudonymDetail
                              embedded
                              tableDetail
                              pseudonym={result}
                              fallbackDomain={fallbackDomain}
                              initialEditMode={Boolean(selectedResult?.editMode)}
                              onClose={clearSelectedResult}
                              onUpdated={(
                                previousDomain,
                                previousPseudonym,
                                updated
                              ) => {
                                const normalized = {
                                  ...updated,
                                  domainName: updated.domainName || previousDomain
                                }
                                setResults(
                                  results.map((entry) => {
                                    const entryDomain =
                                      entry.domainName || fallbackDomain
                                    return entryDomain === previousDomain &&
                                      entry.psn === previousPseudonym
                                      ? normalized
                                      : entry
                                  })
                                )
                                setPseudonymValue(normalized)
                                selectResult(
                                  normalized.domainName || previousDomain,
                                  normalized.psn,
                                  false
                                )
                              }}
                              onDeleted={(deletedDomain, pseudonym) => {
                                removeResult(deletedDomain, pseudonym)
                                clearSelectedResult()
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
              {Array.from({ length: pseudonymFillerRows }, (_, fillerIndex) => (
                <tr
                  key={`pseudonym-filler-${fillerIndex}`}
                  aria-hidden="true"
                  className={`h-[73px] border-t border-gray-200 dark:border-slate-700 ${
                    (pageResults.length + fillerIndex) % 2 === 0
                      ? 'bg-white dark:bg-slate-900'
                      : 'bg-gray-50/80 dark:bg-slate-800/45'
                  }`}
                >
                  <td colSpan={6}>&nbsp;</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          </LoadingOverlay>
        )}
      </Panel>

      {paging && (paging.total > 0 || paging.page > 0) && (
        <div className="w-full">
          <SharedPagination
            page={paging.page}
            pageCount={Math.max(1, pseudonymPageCount)}
            morePagesExist={paging.numberOfMatchesExceedsSearchLimit}
            onPageChange={(nextPage) => loadOtherPage(nextPage)}
            pageSize={paging.pageSize}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            onPageSizeChange={(nextPageSize) => loadOtherPage(0, nextPageSize)}
            alwaysShowPageSize
            disabled={loadingPage}
          />
        </div>
      )}

      {!paging && results.length > 0 && (
        <div className="w-full">
          <Pagination
            total={results.length}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            alwaysShowPageSize
            offerAllPageSizes
            onPageSizeChange={(nextPageSize) => {
              setPageSize(nextPageSize)
              setPage(0)
            }}
          />
        </div>
      )}

      <Dialog
        visible={Boolean(pendingDelete)}
        onHide={() => setPendingDelete(null)}
        header={t('confirmDeleteTitle')}
        className="w-full max-w-lg"
        dismissableMask={!deleting}
      >
        <div className="space-y-4">
          <p>{t('pseudonym.confirmDeleteText')}</p>
          <div className="flex justify-end gap-2">
            <SecondaryOutlinedButton
              label={t('cancel')}
              onClick={() => setPendingDelete(null)}
              disabled={deleting}
            />
            <PrimaryButton
              label={t('delete')}
              onClick={deleteResult}
              loading={deleting}
              className="bg-color-coral border-color-coral hover:bg-color-coral/80"
            />
          </div>
        </div>
      </Dialog>
    </>
  )
}
