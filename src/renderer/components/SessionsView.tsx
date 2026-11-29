/**
 * @file 会话用量列表
 * @description 展示可组合筛选、分页和主要诊断入口，同时保留项目下钻状态。
 */
import React from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Folder,
  Info,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  SessionDiagnosisCause,
  SessionDiagnosisSeverity,
  SessionDiagnosisSummary,
} from '../../shared/costOptimizationTypes';
import { getProjectName, UNKNOWN_PROJECT_KEY } from '../../shared/usageMath';
import type { UsageDateRange, UsageSession } from '../../shared/usageTypes';
import { ICON_SIZE_SMALL } from '../constants/ui';
import { useResultEntrance } from '../hooks/useResultEntrance';
import { useUsageTableFocus } from '../hooks/useUsageTableFocus';
import { resolveRendererLocale } from '../i18n';
import { createCalendarDateRangeFormatter, formatNumber } from '../utils/formatters';
import {
  filterSessionList,
  getSessionProjectOptions,
  paginateSessionList,
  type SessionDiagnosisCauseFilter,
} from '../utils/sessionListFilters';
import {
  DEFAULT_SESSION_PAGE_SIZE,
  loadSessionPageSizePreference,
  saveSessionPageSizePreference,
  SESSION_PAGE_SIZE_OPTIONS,
  type SessionPageSize,
} from '../utils/sessionPageSizePreference';
import SelectMenu, { type SelectMenuOption } from './SelectMenu';
import SessionUsageRow from './SessionUsageRow';

interface SessionsViewProps {
  sessions: UsageSession[];
  dateRange?: UsageDateRange;
  selectedProjectPath: string | null;
  onProjectFilterChange?: (projectPath: string) => void;
  onClearProjectFilter: () => void;
  globalDiagnostics?: SessionDiagnosisSummary[];
  onDiagnosisOpen?: (summary: SessionDiagnosisSummary) => void;
}

interface ProjectFilterChipProps {
  projectPath: string;
  label: string;
  clearLabel: string;
  onClear: () => void;
}

const CAUSES: SessionDiagnosisCause[] = [
  'input-growth',
  'cache-degradation',
  'generation-concentration',
  'model-cost-dominance',
  'interaction-accumulation',
];
const SEVERITIES: SessionDiagnosisSeverity[] = ['warning', 'critical'];
const PAGE_SIZE_SELECT_OPTIONS: readonly SelectMenuOption<SessionPageSize>[] =
  SESSION_PAGE_SIZE_OPTIONS.map((value) => ({ value, label: String(value) }));
const EMPTY_DIAGNOSTICS: SessionDiagnosisSummary[] = [];

const CAUSE_KEYS: Record<
  SessionDiagnosisCause,
  | 'diagnostics.cause.inputGrowth'
  | 'diagnostics.cause.cacheDegradation'
  | 'diagnostics.cause.generationConcentration'
  | 'diagnostics.cause.modelCostDominance'
  | 'diagnostics.cause.interactionAccumulation'
> = {
  'input-growth': 'diagnostics.cause.inputGrowth',
  'cache-degradation': 'diagnostics.cause.cacheDegradation',
  'generation-concentration': 'diagnostics.cause.generationConcentration',
  'model-cost-dominance': 'diagnostics.cause.modelCostDominance',
  'interaction-accumulation': 'diagnostics.cause.interactionAccumulation',
};

export const ProjectFilterChip: React.FC<ProjectFilterChipProps> = ({
  projectPath,
  label,
  clearLabel,
  onClear,
}) => (
  <button
    type="button"
    className="project-filter-chip"
    title={projectPath}
    aria-label={clearLabel}
    onClick={onClear}
  >
    <span>{label}</span>
    <X size={ICON_SIZE_SMALL} aria-hidden="true" />
  </button>
);

const loadInitialPageSize = (): SessionPageSize =>
  typeof window === 'undefined'
    ? DEFAULT_SESSION_PAGE_SIZE
    : loadSessionPageSizePreference(window.localStorage);

const SessionsView: React.FC<SessionsViewProps> = ({
  sessions,
  dateRange,
  selectedProjectPath,
  onProjectFilterChange = () => undefined,
  onClearProjectFilter,
  globalDiagnostics = EMPTY_DIAGNOSTICS,
  onDiagnosisOpen = () => undefined,
}) => {
  const { t, i18n } = useTranslation('analytics');
  const { t: tCommon } = useTranslation('common');
  const { t: tCostOptimization } = useTranslation('costOptimization');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const formatDateRange = React.useMemo(
    () => createCalendarDateRangeFormatter(locale, 'compact'),
    [locale]
  );
  const [query, setQuery] = React.useState('');
  const [cause, setCause] = React.useState<SessionDiagnosisCauseFilter>('all');
  const [severity, setSeverity] = React.useState<SessionDiagnosisSeverity | 'all'>('all');
  const [diagnosisFiltersOpen, setDiagnosisFiltersOpen] = React.useState(false);
  const filterButtonRef = React.useRef<HTMLButtonElement>(null);
  const id = React.useId();
  const filtersId = `${id}-filters`;
  const scaleId = `${id}-scale`;
  const [pageSize, setPageSize] = React.useState<SessionPageSize>(loadInitialPageSize);
  const [currentPage, setCurrentPage] = React.useState(1);
  const [resultGroup, advanceResultGroup] = React.useReducer((group: number) => group + 1, 0);
  const diagnosisBySource = React.useMemo(
    () => new Map(globalDiagnostics.map((summary) => [summary.sourceFile, summary])),
    [globalDiagnostics]
  );
  const projectOptions = React.useMemo(() => {
    const options = getSessionProjectOptions(sessions);

    if (
      selectedProjectPath !== null &&
      !options.some(({ projectPath }) => projectPath === selectedProjectPath)
    ) {
      return [
        ...options,
        { projectPath: selectedProjectPath, projectName: getProjectName(selectedProjectPath) },
      ];
    }

    return options;
  }, [selectedProjectPath, sessions]);
  const projectSelectOptions = React.useMemo<SelectMenuOption<string>[]>(
    () => [
      { value: '', label: t('sessions.filters.allProjects') },
      ...projectOptions.map(({ projectPath, projectName: fallbackName }) => ({
        value: projectPath,
        label: projectPath === UNKNOWN_PROJECT_KEY ? t('projects.unknownProject') : fallbackName,
      })),
    ],
    [projectOptions, t]
  );
  const causeSelectOptions = React.useMemo<SelectMenuOption<SessionDiagnosisCauseFilter>[]>(
    () => [
      { value: 'all', label: t('sessions.filters.allCauses') },
      ...CAUSES.map((diagnosisCause) => ({
        value: diagnosisCause,
        label: tCostOptimization(CAUSE_KEYS[diagnosisCause]),
      })),
      { value: 'none', label: t('sessions.filters.noDiagnosis') },
    ],
    [t, tCostOptimization]
  );
  const severitySelectOptions = React.useMemo<SelectMenuOption<SessionDiagnosisSeverity | 'all'>[]>(
    () => [
      { value: 'all', label: t('sessions.filters.allSeverities') },
      ...SEVERITIES.map((diagnosisSeverity) => ({
        value: diagnosisSeverity,
        label: tCostOptimization(`diagnostics.severity.${diagnosisSeverity}`),
      })),
    ],
    [t, tCostOptimization]
  );
  const filteredSessions = React.useMemo(
    () =>
      filterSessionList({
        sessions,
        diagnostics: globalDiagnostics,
        filters: { query, projectPath: selectedProjectPath, cause, severity },
      }),
    [cause, globalDiagnostics, query, selectedProjectPath, sessions, severity]
  );
  const pagination = React.useMemo(
    () => paginateSessionList(filteredSessions, currentPage, pageSize),
    [currentPage, filteredSessions, pageSize]
  );
  const { searchRef, onRowFocus, onRowBlur } = useUsageTableFocus(pagination.items);
  const maxPageTokens = Math.max(0, ...pagination.items.map(({ totalTokens }) => totalTokens));
  const hasProjectFilter = selectedProjectPath !== null;
  const diagnosisFilterCount = Number(cause !== 'all') + Number(severity !== 'all');
  const hasDiagnosisFilter = diagnosisFilterCount > 0;
  const hasLocalFilters = query.trim() !== '' || hasDiagnosisFilter;
  const hasAnyFilter = hasProjectFilter || hasLocalFilters;
  const projectName = hasProjectFilter ? getProjectName(selectedProjectPath) : '';
  const showFilteredEmpty = filteredSessions.length === 0;
  const showProjectEmpty = hasProjectFilter && !hasLocalFilters;
  const showToolbarClear = hasAnyFilter && !showFilteredEmpty;
  const totalCount = formatNumber(sessions.length, locale);
  const resultCount = hasAnyFilter
    ? t('sessions.resultCount', {
        filtered: formatNumber(filteredSessions.length, locale),
        total: totalCount,
      })
    : t('sessions.count', { count: sessions.length, value: totalCount });
  const resultGroupKey = `${resultGroup}:${selectedProjectPath ?? ''}`;
  const { resultsRef, cancel: cancelEntrance } = useResultEntrance<HTMLDivElement>(
    resultGroupKey,
    showFilteredEmpty ? 'skipped' : 'ready'
  );

  React.useEffect(() => {
    if (pagination.currentPage !== currentPage) {
      setCurrentPage(pagination.currentPage);
    }
  }, [currentPage, pagination.currentPage]);

  React.useEffect(() => {
    setCurrentPage(1);
  }, [selectedProjectPath]);

  const handleProjectChange = (value: string): void => {
    const projectPath = value || null;
    setCurrentPage(1);

    if (projectPath === null) {
      onClearProjectFilter();
      return;
    }

    onProjectFilterChange(projectPath);
  };

  const handleCauseChange = (nextCause: SessionDiagnosisCauseFilter): void => {
    if (nextCause !== cause) {
      advanceResultGroup();
    }
    setCause(nextCause);
    setCurrentPage(1);
  };

  const handleSeverityChange = (nextSeverity: SessionDiagnosisSeverity | 'all'): void => {
    if (nextSeverity !== severity) {
      advanceResultGroup();
    }
    setSeverity(nextSeverity);
    setCurrentPage(1);
  };

  const handlePageSizeChange = (nextPageSize: SessionPageSize): void => {
    if (nextPageSize !== pageSize) {
      advanceResultGroup();
    }
    setPageSize(nextPageSize);
    setCurrentPage(1);

    if (typeof window !== 'undefined') {
      saveSessionPageSizePreference(nextPageSize, window.localStorage);
    }
  };

  const handleClearFilters = (): void => {
    if (hasDiagnosisFilter) {
      advanceResultGroup();
    } else if (!hasProjectFilter) {
      cancelEntrance();
    }
    setQuery('');
    setCause('all');
    setSeverity('all');
    setCurrentPage(1);
    onClearProjectFilter();
    searchRef.current?.focus();
  };

  const handlePageChange = (nextPage: number): void => {
    advanceResultGroup();
    setCurrentPage(nextPage);
  };

  return (
    <section className="sessions-page">
      <header className="sessions-heading">
        <h1>{t('sessions.title')}</h1>
        <span className="sessions-count" aria-live="polite">
          {resultCount}
        </span>
        {hasProjectFilter ? (
          <ProjectFilterChip
            projectPath={selectedProjectPath}
            label={t('sessions.projectFilter', { project: projectName })}
            clearLabel={t('sessions.clearProjectFilter', { project: projectName })}
            onClear={() => {
              handleProjectChange('');
              searchRef.current?.focus();
            }}
          />
        ) : null}
        <span className="sessions-period">
          <CalendarDays size={ICON_SIZE_SMALL} aria-hidden="true" />
          {dateRange ? formatDateRange(dateRange) : tCommon('toolbar.total')}
        </span>
      </header>

      <div className="session-filters">
        <div className="session-filter-controls">
          <label className="session-filter-search">
            <Search size={ICON_SIZE_SMALL} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              aria-label={t('sessions.filters.searchLabel')}
              placeholder={t('sessions.filters.searchPlaceholder')}
              onChange={(event) => {
                cancelEntrance();
                setQuery(event.target.value);
                setCurrentPage(1);
              }}
            />
          </label>
          <div className="session-filter-project">
            <Folder size={ICON_SIZE_SMALL} aria-hidden="true" />
            <SelectMenu
              value={selectedProjectPath ?? ''}
              options={projectSelectOptions}
              ariaLabel={t('sessions.filters.projectLabel')}
              loadingLabel={tCommon('state.loadingOptions')}
              emptyLabel={tCommon('state.noOptions')}
              onChange={handleProjectChange}
            />
          </div>
          <button
            ref={filterButtonRef}
            type="button"
            className="session-filter-toggle"
            aria-expanded={diagnosisFiltersOpen}
            aria-controls={filtersId}
            data-active={hasDiagnosisFilter}
            onClick={() => setDiagnosisFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={ICON_SIZE_SMALL} aria-hidden="true" />
            {hasDiagnosisFilter
              ? t('sessions.filters.active', { count: diagnosisFilterCount })
              : t('sessions.filters.toggle')}
          </button>
          {showToolbarClear ? (
            <button type="button" className="session-filter-clear" onClick={handleClearFilters}>
              {t('sessions.filters.clear')}
            </button>
          ) : null}
        </div>

        <div id={filtersId} hidden={!diagnosisFiltersOpen}>
          {diagnosisFiltersOpen ? (
            <div
              className="session-filter-options"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setDiagnosisFiltersOpen(false);
                  filterButtonRef.current?.focus();
                }
              }}
            >
              <label>
                <span>{t('sessions.filters.causeLabel')}</span>
                <SelectMenu
                  value={cause}
                  options={causeSelectOptions}
                  ariaLabel={t('sessions.filters.causeLabel')}
                  loadingLabel={tCommon('state.loadingOptions')}
                  emptyLabel={tCommon('state.noOptions')}
                  onChange={handleCauseChange}
                />
              </label>
              <label>
                <span>{t('sessions.filters.severityLabel')}</span>
                <SelectMenu
                  value={severity}
                  options={severitySelectOptions}
                  ariaLabel={t('sessions.filters.severityLabel')}
                  loadingLabel={tCommon('state.loadingOptions')}
                  emptyLabel={tCommon('state.noOptions')}
                  onChange={handleSeverityChange}
                />
              </label>
            </div>
          ) : null}
        </div>
      </div>

      <div className="session-list-panel">
        {showFilteredEmpty ? (
          <div className="session-filter-empty">
            <h2>
              {showProjectEmpty
                ? t('sessions.filteredEmptyTitle')
                : t('sessions.filters.emptyTitle')}
            </h2>
            <p>
              {showProjectEmpty
                ? t('sessions.filteredEmptyDescription')
                : t('sessions.filters.emptyDescription')}
            </p>
            <button type="button" className="session-filter-clear" onClick={handleClearFilters}>
              {showProjectEmpty ? t('sessions.showAll') : t('sessions.filters.clear')}
            </button>
          </div>
        ) : (
          <div
            className="session-table"
            role="table"
            aria-label={t('sessions.title')}
            aria-colcount={5}
          >
            <div className="session-list-row session-list-head" role="row">
              <span role="columnheader" aria-colindex={1}>
                {t('sessions.session')}
              </span>
              <span role="columnheader" aria-colindex={2} className="session-secondary-column">
                {t('sessions.project')}
              </span>
              <span role="columnheader" aria-colindex={3} className="session-secondary-column">
                {t('sessions.date')}
              </span>
              <div
                role="columnheader"
                aria-colindex={4}
                aria-label={t('sessions.total')}
                className="session-total-heading"
              >
                <details
                  className="session-scale"
                  onBlur={(event) => {
                    event.currentTarget.removeAttribute('open');
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      event.currentTarget.removeAttribute('open');
                    }
                  }}
                >
                  <summary aria-label={t('sessions.scaleHelp')} aria-describedby={scaleId}>
                    <Info size={ICON_SIZE_SMALL} aria-hidden="true" />
                  </summary>
                  <span id={scaleId}>{t('sessions.scaleDescription')}</span>
                </details>
                {t('sessions.total')}
              </div>
              <span role="columnheader" aria-colindex={5}>
                {t('sessions.status')}
              </span>
            </div>
            <div
              key={resultGroupKey}
              ref={resultsRef}
              role="rowgroup"
              onFocus={onRowFocus}
              onBlur={onRowBlur}
            >
              {pagination.items.map((session) => {
                const diagnosis = diagnosisBySource.get(session.sourceFile);
                const finding = diagnosis?.primaryFinding;
                const diagnosisAction =
                  diagnosis && finding
                    ? {
                        cause: tCostOptimization(CAUSE_KEYS[finding.cause]),
                        severity: finding.severity,
                        onOpen: () => onDiagnosisOpen(diagnosis),
                      }
                    : undefined;

                return (
                  <SessionUsageRow
                    key={session.sourceFile}
                    session={session}
                    locale={locale}
                    maxPageTokens={maxPageTokens}
                    diagnosis={diagnosisAction}
                  />
                );
              })}
            </div>
          </div>
        )}

        <footer className="session-pagination">
          <div className="session-pagination-size">
            <span>{t('sessions.pagination.pageSize')}</span>
            <SelectMenu
              value={pageSize}
              options={PAGE_SIZE_SELECT_OPTIONS}
              ariaLabel={t('sessions.pagination.pageSize')}
              loadingLabel={tCommon('state.loadingOptions')}
              emptyLabel={tCommon('state.noOptions')}
              onChange={handlePageSizeChange}
            />
          </div>
          <span>
            {t('sessions.pagination.range', {
              start: formatNumber(pagination.rangeStart, locale),
              end: formatNumber(pagination.rangeEnd, locale),
              total: formatNumber(pagination.totalItems, locale),
            })}
          </span>
          <div className="session-pagination-navigation">
            <button
              type="button"
              aria-label={t('sessions.pagination.previous')}
              disabled={pagination.currentPage === 1}
              onClick={() => handlePageChange(pagination.currentPage - 1)}
            >
              <ChevronLeft size={ICON_SIZE_SMALL} aria-hidden="true" />
            </button>
            <span role="status">
              {t('sessions.pagination.page', {
                current: formatNumber(pagination.currentPage, locale),
                total: formatNumber(pagination.totalPages, locale),
              })}
            </span>
            <button
              type="button"
              aria-label={t('sessions.pagination.next')}
              disabled={pagination.currentPage === pagination.totalPages}
              onClick={() => handlePageChange(pagination.currentPage + 1)}
            >
              <ChevronRight size={ICON_SIZE_SMALL} aria-hidden="true" />
            </button>
          </div>
        </footer>
      </div>
    </section>
  );
};

export default SessionsView;
