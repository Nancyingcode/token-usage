/**
 * @file Project analytics workspace
 * @description Presents project summary metrics, a compact usage-share chart, and a searchable project table.
 */
import React, { useId, useMemo, useState } from 'react';
import { CalendarDays, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { UNKNOWN_PROJECT_KEY } from '../../shared/usageMath';
import type { UsageDateRange, UsageProject } from '../../shared/usageTypes';
import { ICON_SIZE_SMALL } from '../constants/ui';
import { useResultEntrance } from '../hooks/useResultEntrance';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { useUsageTableFocus } from '../hooks/useUsageTableFocus';
import { resolveRendererLocale } from '../i18n';
import {
  createCalendarDateRangeFormatter,
  formatNumber,
  formatPercent,
  formatShortDateTime,
  formatTokenCount,
} from '../utils/formatters';
import {
  buildProjectChartEntries,
  buildProjectRow,
  filterAndSortProjects,
  type ProjectChartEntry,
  type ProjectSortKey,
} from '../utils/projectViewModel';
import SelectMenu, { type SelectMenuOption } from './SelectMenu';
import UsageRowDetails from './UsageRowDetails';

interface ProjectsViewProps {
  projects: UsageProject[];
  dateRange?: UsageDateRange;
  onProjectSelect: (projectPath: string) => void;
}

type ProjectDonutDatum = UsageProject | ProjectChartEntry;

export interface ProjectDonutSegment {
  project: ProjectDonutDatum;
  key: string;
  percentage: number;
  startPercentage: number;
  toneIndex: number;
  tooltipXPercent: number;
  tooltipYPercent: number;
}

type ProjectTooltipStyle = React.CSSProperties & {
  '--project-tooltip-x': string;
  '--project-tooltip-y': string;
};

const DONUT_VIEWBOX_SIZE = 296;
const DONUT_VIEWBOX = `0 0 ${DONUT_VIEWBOX_SIZE} ${DONUT_VIEWBOX_SIZE}`;
const DONUT_CENTER = DONUT_VIEWBOX_SIZE / 2;
const DONUT_RADIUS = 112;
const TOOLTIP_ANCHOR_RADIUS = 126;
const PERCENT_SCALE = 100;
const FULL_CIRCLE_DEGREES = 360;
const HALF_CIRCLE_DEGREES = 180;
const DONUT_START_ANGLE = -90;
const PROJECT_SHARE_FRACTION_DIGITS = 1;
// 小扇区的弧长不足以容纳百分比，统一在图例标注。分隔缝最多占扇区的四分之一。
const SEGMENT_GAP_PERCENT = 0.9;
const MAX_GAP_FRACTION = 0.25;
const PROJECT_COLOR_COUNT = 8;
const ACTIVATION_KEYS = new Set(['Enter', ' ']);
const OTHER_PROJECT_KEY = '__other-projects__';

const isChartEntry = (project: ProjectDonutDatum): project is ProjectChartEntry =>
  'kind' in project;

const isNavigableProject = (project: ProjectDonutDatum): boolean =>
  !isChartEntry(project) || project.kind === 'project';

const getProjectKey = (project: ProjectDonutDatum): string =>
  isChartEntry(project) && project.kind === 'other'
    ? OTHER_PROJECT_KEY
    : (project.projectPath ?? OTHER_PROJECT_KEY);

export const buildProjectDonutSegments = (
  projects: readonly ProjectDonutDatum[]
): ProjectDonutSegment[] => {
  const totalTokens = projects.reduce((total, project) => total + project.totalTokens, 0);

  if (totalTokens <= 0) {
    return [];
  }

  let startPercentage = 0;

  return projects.flatMap((project, index) => {
    if (project.totalTokens <= 0) {
      return [];
    }

    const percentage = (project.totalTokens / totalTokens) * PERCENT_SCALE;
    const midpointAngle =
      DONUT_START_ANGLE +
      ((startPercentage + percentage / 2) / PERCENT_SCALE) * FULL_CIRCLE_DEGREES;
    const midpointRadians = (midpointAngle * Math.PI) / HALF_CIRCLE_DEGREES;
    const directionX = Math.cos(midpointRadians);
    const directionY = Math.sin(midpointRadians);
    const segment = {
      project,
      key: getProjectKey(project),
      percentage,
      startPercentage,
      toneIndex: (index % PROJECT_COLOR_COUNT) + 1,
      tooltipXPercent:
        ((DONUT_CENTER + directionX * TOOLTIP_ANCHOR_RADIUS) / DONUT_VIEWBOX_SIZE) * PERCENT_SCALE,
      tooltipYPercent:
        ((DONUT_CENTER + directionY * TOOLTIP_ANCHOR_RADIUS) / DONUT_VIEWBOX_SIZE) * PERCENT_SCALE,
    };

    startPercentage += percentage;
    return [segment];
  });
};

const ProjectsView: React.FC<ProjectsViewProps> = ({ projects, dateRange, onProjectSelect }) => {
  const { unit } = useTokenDisplay();
  const { t, i18n } = useTranslation('analytics');
  const { t: tCommon } = useTranslation('common');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const formatDateRange = useMemo(
    () => createCalendarDateRangeFormatter(locale, 'compact'),
    [locale]
  );
  const chartId = useId();
  const [hoveredProjectKey, setHoveredProjectKey] = useState<string | null>(null);
  const [focusedProjectKey, setFocusedProjectKey] = useState<string | null>(null);
  const [isCenterHovered, setIsCenterHovered] = useState(false);
  const [isCenterFocused, setIsCenterFocused] = useState(false);
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<ProjectSortKey>('tokens');
  const sortOptions = useMemo<SelectMenuOption<ProjectSortKey>[]>(
    () => [
      { value: 'tokens', label: t('projects.sort.tokens') },
      { value: 'sessions', label: t('projects.sort.sessions') },
      { value: 'activity', label: t('projects.sort.activity') },
      { value: 'name', label: t('projects.sort.name') },
    ],
    [t]
  );
  const chartEntries = useMemo(() => buildProjectChartEntries(projects), [projects]);
  const includesOtherProjects = chartEntries.some(({ kind }) => kind === 'other');
  const segments = useMemo(() => buildProjectDonutSegments(chartEntries), [chartEntries]);
  const visibleProjects = useMemo(
    () => filterAndSortProjects(projects, query, sortKey),
    [projects, query, sortKey]
  );
  const { searchRef, onRowFocus, onRowBlur } = useUsageTableFocus(visibleProjects);
  const hasVisibleProjects = visibleProjects.length > 0;
  const hasSearch = query.trim().length > 0;
  const { resultsRef, cancel: cancelEntrance } = useResultEntrance<HTMLTableSectionElement>(
    sortKey,
    hasVisibleProjects ? 'ready' : 'skipped'
  );
  const totalTokens = projects.reduce((total, project) => total + project.totalTokens, 0);
  const totalSessions = projects.reduce((total, project) => total + project.sessionCount, 0);
  const topProject = chartEntries[0];
  const activeProjectKey = hoveredProjectKey ?? focusedProjectKey;
  const activeSegment = segments.find(({ key }) => key === activeProjectKey);
  const formattedTotalTokens = formatTokenCount(totalTokens, locale, unit);
  const formattedProjectCount = formatNumber(projects.length, locale);
  const isCenterTooltipVisible = isCenterHovered || isCenterFocused;
  const unknownDateLabel = tCommon('value.unknownDate');

  const getDisplayName = (project: ProjectDonutDatum): string => {
    if (isChartEntry(project) && project.kind === 'other') {
      return t('projects.otherProjects');
    }

    return project.projectName === UNKNOWN_PROJECT_KEY
      ? t('projects.unknownProject')
      : project.projectName;
  };

  const getDisplayPath = (project: ProjectDonutDatum): string | undefined =>
    project.projectPath === UNKNOWN_PROJECT_KEY
      ? t('projects.unknownProject')
      : project.projectPath;

  const activateProject = (project: ProjectDonutDatum): void => {
    if (isNavigableProject(project) && project.projectPath) {
      onProjectSelect(project.projectPath);
    }
  };

  const handleSegmentKeyDown = (
    event: React.KeyboardEvent<SVGGElement>,
    project: ProjectDonutDatum
  ): void => {
    if (!ACTIVATION_KEYS.has(event.key) || !isNavigableProject(project)) {
      return;
    }

    event.preventDefault();
    activateProject(project);
  };

  const searchProjects = (nextQuery: string): void => {
    cancelEntrance();
    setQuery(nextQuery);
  };
  const topProjectName = topProject ? getDisplayName(topProject) : tCommon('value.notSet');

  return (
    <section className="page-stack project-workspace">
      <header className="project-heading">
        <h1>{t('projects.title')}</h1>
        <span className="project-count">
          {t('projects.count', { count: projects.length, value: formattedProjectCount })}
        </span>
        <span className="project-period">
          <CalendarDays size={ICON_SIZE_SMALL} aria-hidden="true" />
          {dateRange ? formatDateRange(dateRange) : tCommon('toolbar.total')}
        </span>
      </header>

      <section className="panel project-summary-panel" aria-label={t('projects.summary.label')}>
        <dl className="project-summary-grid">
          <div>
            <dt>{t('projects.summary.totalTokens')}</dt>
            <dd>{formattedTotalTokens}</dd>
          </div>
          <div>
            <dt>{t('projects.summary.totalSessions')}</dt>
            <dd>{formatNumber(totalSessions, locale)}</dd>
          </div>
          <div>
            <dt>{t('projects.summary.topProject')}</dt>
            <dd title={topProjectName}>{topProjectName}</dd>
          </div>
        </dl>
      </section>

      <article className="panel project-donut-panel">
        <header className="project-chart-heading">
          <h2>{t('projects.chartTitle')}</h2>
          {includesOtherProjects ? <p>{t('projects.chartSummary')}</p> : null}
        </header>
        <div className="project-donut-layout">
          <div className="project-donut-stage">
            <svg
              className="project-donut-chart"
              viewBox={DONUT_VIEWBOX}
              role="group"
              aria-labelledby={`${chartId}-title ${chartId}-description`}
            >
              <title id={`${chartId}-title`}>{t('projects.chartLabel')}</title>
              <desc id={`${chartId}-description`}>{t('projects.chartDescription')}</desc>
              <circle
                className="project-donut-track"
                cx={DONUT_CENTER}
                cy={DONUT_CENTER}
                r={DONUT_RADIUS}
                pathLength={PERCENT_SCALE}
              />
              {segments.map((segment) => {
                const { project, key, percentage, startPercentage, toneIndex } = segment;
                const gap =
                  segments.length > 1
                    ? Math.min(SEGMENT_GAP_PERCENT, percentage * MAX_GAP_FRACTION)
                    : 0;
                const visibleShare = percentage - gap;
                const share = formatPercent(percentage, locale, PROJECT_SHARE_FRACTION_DIGITS);
                const tokens = formatNumber(project.totalTokens, locale);
                const sessions = formatNumber(project.sessionCount, locale);
                const lastActive = formatShortDateTime(
                  project.lastActivityAt,
                  locale,
                  unknownDateLabel
                );
                const isActive = activeProjectKey === key;
                const navigable = isNavigableProject(project);
                const projectName = getDisplayName(project);
                const accessibleLabel = navigable
                  ? t('projects.segmentLabel', {
                      project: projectName,
                      share,
                      tokens,
                      count: project.sessionCount,
                      sessions,
                      lastActive,
                    })
                  : t('projects.otherSegmentLabel', {
                      project: projectName,
                      count: isChartEntry(project) ? project.projectCount : 0,
                      share,
                      tokens,
                    });

                return (
                  <g
                    key={key}
                    className={`project-donut-segment project-donut-tone-${toneIndex}${
                      isActive ? ' is-active' : ''
                    }${navigable ? '' : ' is-static'}`}
                    role={navigable ? 'button' : 'img'}
                    tabIndex={navigable ? 0 : undefined}
                    aria-label={accessibleLabel}
                    aria-describedby={isActive ? `${chartId}-tooltip` : undefined}
                    onClick={navigable ? () => activateProject(project) : undefined}
                    onKeyDown={
                      navigable ? (event) => handleSegmentKeyDown(event, project) : undefined
                    }
                    onPointerEnter={() => setHoveredProjectKey(key)}
                    onPointerLeave={() =>
                      setHoveredProjectKey((current) => (current === key ? null : current))
                    }
                    onFocus={navigable ? () => setFocusedProjectKey(key) : undefined}
                    onBlur={
                      navigable
                        ? () =>
                            setFocusedProjectKey((current) => (current === key ? null : current))
                        : undefined
                    }
                  >
                    <circle
                      className="project-donut-segment-hit"
                      cx={DONUT_CENTER}
                      cy={DONUT_CENTER}
                      r={DONUT_RADIUS}
                      pathLength={PERCENT_SCALE}
                      strokeDasharray={`${percentage} ${PERCENT_SCALE - percentage}`}
                      strokeDashoffset={-startPercentage}
                      transform={`rotate(${DONUT_START_ANGLE} ${DONUT_CENTER} ${DONUT_CENTER})`}
                    />
                    <circle
                      className="project-donut-segment-visible"
                      cx={DONUT_CENTER}
                      cy={DONUT_CENTER}
                      r={DONUT_RADIUS}
                      pathLength={PERCENT_SCALE}
                      strokeDasharray={`${visibleShare} ${PERCENT_SCALE - visibleShare}`}
                      strokeDashoffset={-(startPercentage + gap / 2)}
                      transform={`rotate(${DONUT_START_ANGLE} ${DONUT_CENTER} ${DONUT_CENTER})`}
                    />
                  </g>
                );
              })}
            </svg>
            <div
              className="project-donut-center"
              tabIndex={0}
              aria-describedby={isCenterTooltipVisible ? `${chartId}-center-tooltip` : undefined}
              onPointerEnter={() => setIsCenterHovered(true)}
              onPointerLeave={() => setIsCenterHovered(false)}
              onFocus={() => setIsCenterFocused(true)}
              onBlur={() => setIsCenterFocused(false)}
            >
              <strong className="project-donut-center-value">{formattedTotalTokens}</strong>
              <span>{t('projects.totalTokens')}</span>
            </div>
            {isCenterTooltipVisible ? (
              <div
                id={`${chartId}-center-tooltip`}
                className="project-donut-center-tooltip"
                role="tooltip"
              >
                <span>{t('projects.totalTokens')}</span>
                <strong>{formatNumber(totalTokens, locale)}</strong>
              </div>
            ) : null}
            {activeSegment ? (
              <div
                id={`${chartId}-tooltip`}
                className="project-donut-tooltip"
                role="tooltip"
                style={
                  {
                    '--project-tooltip-x': `${activeSegment.tooltipXPercent}%`,
                    '--project-tooltip-y': `${activeSegment.tooltipYPercent}%`,
                  } as ProjectTooltipStyle
                }
              >
                <strong>{getDisplayName(activeSegment.project)}</strong>
                <dl>
                  {getDisplayPath(activeSegment.project) ? (
                    <div>
                      <dt>{t('projects.path')}</dt>
                      <dd title={getDisplayPath(activeSegment.project)}>
                        {getDisplayPath(activeSegment.project)}
                      </dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>{t('projects.share')}</dt>
                    <dd>
                      {formatPercent(
                        activeSegment.percentage,
                        locale,
                        PROJECT_SHARE_FRACTION_DIGITS
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{t('projects.tokens')}</dt>
                    <dd>{formatNumber(activeSegment.project.totalTokens, locale)}</dd>
                  </div>
                  <div>
                    <dt>{t('projects.sessions')}</dt>
                    <dd>{formatNumber(activeSegment.project.sessionCount, locale)}</dd>
                  </div>
                  <div>
                    <dt>{t('projects.lastActive')}</dt>
                    <dd>
                      {formatShortDateTime(
                        activeSegment.project.lastActivityAt,
                        locale,
                        unknownDateLabel
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </div>
          <aside className="project-donut-legend">
            <ul aria-label={t('projects.legendLabel')}>
              {segments.map(({ project, key, percentage, toneIndex }) => {
                const share = formatPercent(percentage, locale, PROJECT_SHARE_FRACTION_DIGITS);
                const isActive = activeProjectKey === key;
                const navigable = isNavigableProject(project);
                const itemClassName = `project-donut-legend-item project-donut-tone-${toneIndex}${
                  isActive ? ' is-active' : ''
                }${navigable ? '' : ' is-static'}`;
                const content = (
                  <>
                    <span className="project-donut-legend-name" title={getDisplayPath(project)}>
                      {getDisplayName(project)}
                    </span>
                    <span className="project-donut-legend-share">{share}</span>
                    <span className="project-donut-legend-track" aria-hidden="true">
                      <span style={{ width: `${percentage}%` }} />
                    </span>
                  </>
                );

                return (
                  <li key={key}>
                    {navigable ? (
                      <button
                        type="button"
                        className={itemClassName}
                        aria-label={t('projects.legendItemLabel', {
                          project: getDisplayName(project),
                          share,
                        })}
                        aria-describedby={isActive ? `${chartId}-tooltip` : undefined}
                        onClick={() => activateProject(project)}
                        onPointerEnter={() => setHoveredProjectKey(key)}
                        onPointerLeave={() =>
                          setHoveredProjectKey((current) => (current === key ? null : current))
                        }
                        onFocus={() => setFocusedProjectKey(key)}
                        onBlur={() =>
                          setFocusedProjectKey((current) => (current === key ? null : current))
                        }
                      >
                        {content}
                      </button>
                    ) : (
                      <div className={itemClassName}>{content}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </aside>
        </div>
      </article>

      <section className="project-list-panel">
        <div className="project-list-heading">
          <h2>{t('projects.list.title')}</h2>
          <span className="project-list-count" role="status">
            {hasSearch
              ? t('projects.list.filteredCount', {
                  visible: formatNumber(visibleProjects.length, locale),
                  total: formattedProjectCount,
                })
              : null}
          </span>
        </div>
        <div className="project-list-controls">
          <label className="project-list-search">
            <Search size={ICON_SIZE_SMALL} aria-hidden="true" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              placeholder={t('projects.search.placeholder')}
              aria-label={t('projects.search.label')}
              onChange={(event) => searchProjects(event.target.value)}
            />
          </label>
          <SelectMenu
            className="project-list-sort"
            value={sortKey}
            options={sortOptions}
            ariaLabel={t('projects.sort.label')}
            loadingLabel={tCommon('state.loadingOptions')}
            emptyLabel={tCommon('state.noOptions')}
            onChange={setSortKey}
          />
        </div>

        {hasVisibleProjects ? (
          <div className="project-table-scroll">
            <table className="project-table" aria-label={t('projects.list.label')}>
              <thead>
                <tr>
                  <th scope="col">{t('projects.project')}</th>
                  <th scope="col" className="table-cell--numeric usage-table-total">
                    {t('projects.totalTokens')}
                  </th>
                  <th scope="col" className="table-cell--numeric project-secondary-column">
                    {t('projects.share')}
                  </th>
                  <th scope="col" className="table-cell--numeric project-secondary-column">
                    {t('projects.sessions')}
                  </th>
                  <th scope="col" className="project-action-column">
                    {t('projects.action')}
                  </th>
                </tr>
              </thead>
              <tbody key={sortKey} ref={resultsRef} onFocus={onRowFocus} onBlur={onRowBlur}>
                {visibleProjects.map((project) => {
                  const row = buildProjectRow(project);
                  const projectName = getDisplayName(project);
                  const projectPath = getDisplayPath(project);
                  const share = formatPercent(
                    totalTokens > 0 ? (project.totalTokens / totalTokens) * PERCENT_SCALE : 0,
                    locale,
                    PROJECT_SHARE_FRACTION_DIGITS
                  );
                  const sessions = formatNumber(project.sessionCount, locale);
                  const detailFields = [
                    ...(projectPath
                      ? [{ label: t('projects.path'), value: projectPath, fullWidth: true }]
                      : []),
                    ...(unit === 'full'
                      ? []
                      : [
                          {
                            label: t('projects.totalTokens'),
                            value: formatNumber(project.totalTokens, locale),
                          },
                          {
                            label: t('overview.input'),
                            value: formatNumber(project.inputTokens, locale),
                          },
                          {
                            label: t('overview.cached'),
                            value: formatNumber(project.cachedInputTokens, locale),
                          },
                          {
                            label: t('overview.output'),
                            value: formatNumber(project.outputTokens, locale),
                          },
                        ]),
                    { label: t('projects.share'), value: share },
                    { label: t('projects.sessions'), value: sessions },
                    {
                      label: t('projects.averageTokens'),
                      value: formatTokenCount(
                        Math.round(row.averageTokensPerSession),
                        locale,
                        unit
                      ),
                    },
                    {
                      label: t('projects.cacheRatio'),
                      value: formatPercent(row.cacheInputRatio * PERCENT_SCALE, locale),
                    },
                    {
                      label: t('projects.lastActive'),
                      value: formatShortDateTime(project.lastActivityAt, locale, unknownDateLabel),
                    },
                  ];
                  return (
                    <tr key={project.projectPath}>
                      <th scope="row" className="project-name-cell" aria-label={projectName}>
                        <UsageRowDetails name={projectName} fields={detailFields}>
                          <span className="project-name-copy">
                            <strong title={projectName}>{projectName}</strong>
                            {projectPath ? (
                              <small className="project-secondary-column" title={projectPath}>
                                {projectPath}
                              </small>
                            ) : null}
                          </span>
                        </UsageRowDetails>
                      </th>
                      <td className="table-cell--numeric usage-table-total">
                        {formatTokenCount(project.totalTokens, locale, unit)}
                      </td>
                      <td className="table-cell--numeric project-secondary-column">{share}</td>
                      <td className="table-cell--numeric project-secondary-column">{sessions}</td>
                      <td className="project-action-column">
                        <button
                          type="button"
                          className="secondary-button project-session-action"
                          aria-label={t('projects.viewSessionsFor', { project: projectName })}
                          onClick={() => activateProject(project)}
                        >
                          {t('projects.viewSessions')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="project-search-empty">
            <strong>{t('projects.search.emptyTitle')}</strong>
            <p>{t('projects.search.emptyDescription')}</p>
            <button
              type="button"
              className="secondary-button"
              onClick={() => {
                searchProjects('');
                searchRef.current?.focus();
              }}
            >
              {t('projects.search.clear')}
            </button>
          </div>
        )}
      </section>
    </section>
  );
};

export default ProjectsView;
