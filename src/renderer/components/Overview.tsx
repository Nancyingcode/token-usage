/**
 * @file 用量概览视图
 * @description
 * 展示令牌与成本摘要、每日趋势和活动分布，并计算图表所需的展示模型。
 */
import { PricingQualityNotice } from './PricingQualityNotice';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  Coins,
  FileCode2,
  LockKeyhole,
  MessageSquareText,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  AccountTokenActivity,
  AccountTokenActivityDay,
} from '../../shared/accountTokenActivityTypes';
import { parseCalendarDate } from '../../shared/calendarDate';
import type {
  CostEstimate,
  ModelPricingEntry,
  UnknownModelPricing,
} from '../../shared/budgetTypes';
import { buildOverviewCostEstimates } from '../../shared/pricing';
import { buildUsageSummary, getLocalDateKey } from '../../shared/usageMath';
import { getCachePercentage } from '../../shared/usageMetrics';
import type { UsageDateRange, UsageDay, UsagePeriod, UsageSummary } from '../../shared/usageTypes';
import { resolveRendererLocale } from '../i18n';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { ICON_SIZE_SMALL } from '../constants/ui';
import {
  ACTIVITY_WEEK_COUNT,
  buildActivityCells,
  buildActivityMonthLabels,
  getClippedActivityRange,
} from '../utils/activityGrid';
import type { OverviewDateFilter } from '../utils/appContentModel';
import {
  createCalendarDateRangeFormatter,
  formatNumber,
  formatTokenCount,
  formatUsd,
} from '../utils/formatters';
import {
  addAccountTrendFallback,
  buildOverviewTrendBuckets,
  buildTrendTokenTicks,
  getAccountTrendRange,
  getTrendTokenTotal,
  type OverviewTrendDay,
} from '../utils/overviewTrend';
import MetricCard from './MetricCard';
import OverviewMetricGrid from './OverviewMetricGrid';
import PageHeader from './PageHeader';

interface OverviewProps {
  summary?: UsageSummary;
  accountActivity?: AccountTokenActivity | null;
  pricing: ModelPricingEntry[];
  unknownModelPricing?: UnknownModelPricing;
  period: UsagePeriod;
  scannedAt?: string;
  overviewDateFilter?: OverviewDateFilter;
  periodDateRange?: UsageDateRange;
}

interface TrendChartProps {
  days: OverviewTrendDay[];
  dailyCosts: Map<string, CostEstimate>;
  filterKey: string;
  showTokenSources: boolean;
}

interface ActivityGridProps {
  days: UsageDay[];
  accountDays?: readonly AccountTokenActivityDay[];
  period: UsagePeriod | UsageDateRange;
  anchorDate: string;
  sessionCount?: number;
}

const TREND_HISTORY_DAYS = 24;
const EMPTY_SUMMARY = buildUsageSummary([]);
const EMPTY_ACCOUNT_DAYS: readonly AccountTokenActivityDay[] = [];
const WEEK_SUMMARY_DAYS = 7;
const ISO_DATE_LENGTH = 10;
const CHART_VIEWBOX_WIDTH = 584;
const CHART_VIEWBOX_HEIGHT = 212;
const CHART_VIEWBOX = `0 0 ${CHART_VIEWBOX_WIDTH} ${CHART_VIEWBOX_HEIGHT}`;
const CHART_LEFT = 24;
const CHART_RIGHT = 560;
const CHART_BASELINE = 178;
const CHART_VERTICAL_RANGE = 136;
const CHART_AXIS_LABEL_GAP = 8;
const CHART_PEAK_LABEL_OFFSET_X = 6;
const CHART_PEAK_LABEL_OFFSET_Y = 9;
const DATE_LABEL_START_INDEX = 5;
const CHART_DATE_LABEL_Y = 208;
const MAX_X_AXIS_LABEL_COUNT = 8;
const TOOLTIP_LEFT_BOUNDARY = 160;
const TOOLTIP_RIGHT_BOUNDARY = 424;
const TREND_HIT_RADIUS = 12;
const ACTIVE_POINT_RADIUS = 4.8;
const INACTIVE_POINT_RADIUS = 2.4;
const PERCENT_SCALE = 100;

export type TooltipPlacement = 'left' | 'center' | 'right';

export interface TrendPoint {
  x: number;
  y: number;
  day: OverviewTrendDay;
  cost: number;
  pricingIncomplete: boolean;
  assumedPricing: boolean;
  conditionalPricing?: boolean;
  placement: TooltipPlacement;
}

const getOverviewFilterKey = (period: UsagePeriod, range?: UsageDateRange): string =>
  range ? `${range.startDate}:${range.endDate}` : period;

const getTrendY = (tokens: number, max: number): number =>
  CHART_BASELINE - (tokens / max) * CHART_VERTICAL_RANGE;

export const buildTrendPoints = (
  days: OverviewTrendDay[],
  max: number,
  dailyCosts: Map<string, CostEstimate>
): TrendPoint[] => {
  return days.map((day, index) => {
    const x =
      days.length <= 1
        ? CHART_LEFT
        : CHART_LEFT + (index / (days.length - 1)) * (CHART_RIGHT - CHART_LEFT);
    const y = getTrendY(getTrendTokenTotal(day), max);
    const costEstimate = dailyCosts.get(day.date);

    return {
      x,
      y,
      day,
      cost: costEstimate?.pricedCostUsd ?? 0,
      pricingIncomplete: (costEstimate?.unpricedTokens ?? 0) > 0,
      assumedPricing: (costEstimate?.assumedTokens ?? 0) > 0,
      ...(costEstimate?.conditionAssumedTokens ? { conditionalPricing: true } : {}),
      placement: getTooltipPlacement(x),
    };
  });
};

const getTooltipPlacement = (x: number): TooltipPlacement => {
  if (x < TOOLTIP_LEFT_BOUNDARY) {
    return 'left';
  }

  if (x > TOOLTIP_RIGHT_BOUNDARY) {
    return 'right';
  }

  return 'center';
};

const toChartPercentage = (value: number, size: number): string =>
  `${(value / size) * PERCENT_SCALE}%`;

const getTooltipStyle = (point: TrendPoint): React.CSSProperties => {
  return {
    '--tooltip-x': toChartPercentage(point.x, CHART_VIEWBOX_WIDTH),
    '--tooltip-y': toChartPercentage(point.y, CHART_VIEWBOX_HEIGHT),
  } as React.CSSProperties;
};

const formatActivityDate = (value: string, formatter: Intl.DateTimeFormat): string => {
  const date = parseCalendarDate(value);
  return date ? formatter.format(date) : value;
};

const getTrendAxisPoints = (points: TrendPoint[], showEndpoints: boolean): TrendPoint[] => {
  if (!showEndpoints) {
    const step = Math.max(1, Math.ceil(points.length / MAX_X_AXIS_LABEL_COUNT));
    return points.filter((_, index) => index % step === 0);
  }

  const labelCount = Math.min(points.length, MAX_X_AXIS_LABEL_COUNT);
  if (labelCount < 2) {
    return points;
  }

  const step = (points.length - 1) / (labelCount - 1);
  return Array.from({ length: labelCount }, (_, index) => points[Math.round(index * step)]);
};

const shouldShowAssumedPricing = (
  assumedPricing: boolean,
  pricingIncomplete: boolean,
  isDateRange: boolean
): boolean => assumedPricing && (isDateRange || !pricingIncomplete);

const TrendChart: React.FC<TrendChartProps> = ({
  days,
  dailyCosts,
  filterKey,
  showTokenSources,
}) => {
  const { unit } = useTokenDisplay();
  const { t: tBudgets } = useTranslation('budgets');
  const { t, i18n } = useTranslation('analytics');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [rangeMotion, setRangeMotion] = useState({ filterKey, shouldAnimate: false });
  if (rangeMotion.filterKey !== filterKey) {
    setRangeMotion({ filterKey, shouldAnimate: true });
  }
  const rangeMotionClass = rangeMotion.shouldAnimate ? 'trend-range-enter' : undefined;
  const isDateRange = days[0]?.endDate !== undefined;
  const { peakTokens, ticks, points } = useMemo(() => {
    const peakTokens = Math.max(0, ...days.map(getTrendTokenTotal));
    const tickValues = buildTrendTokenTicks(peakTokens);
    const scaleMax = tickValues[tickValues.length - 1];
    const ticks = tickValues.map((value) => ({ value, y: getTrendY(value, scaleMax) }));
    const formatRange = isDateRange ? createCalendarDateRangeFormatter(locale) : undefined;
    const points = buildTrendPoints(days, scaleMax, dailyCosts).map((point) => {
      const { date, endDate, accountFallbackTokens, sessionCount, totalTokens } = point.day;
      const dateLabel = formatRange && endDate ? formatRange({ startDate: date, endDate }) : date;
      const hasLocalBreakdown =
        !showTokenSources ||
        (sessionCount > 0 && (totalTokens > 0 || accountFallbackTokens === undefined));
      const sources: string[] = [];
      if (showTokenSources && hasLocalBreakdown) {
        sources.push(t('overview.activityLocal', { tokens: formatNumber(totalTokens, locale) }));
      }
      if (accountFallbackTokens !== undefined) {
        sources.push(
          t('overview.activityAccount', { tokens: formatNumber(accountFallbackTokens, locale) })
        );
      }
      return { ...point, dateLabel, hasLocalBreakdown, sources };
    });
    return { peakTokens, ticks, points };
  }, [dailyCosts, days, isDateRange, locale, showTokenSources, t]);
  const activePoint = points.find(({ day }) => day.date === activeDate);
  if (activeDate !== null && !activePoint) {
    setActiveDate(null);
  }
  const peakPoint =
    peakTokens > 0 ? points.find(({ day }) => getTrendTokenTotal(day) === peakTokens) : null;
  const alignPeakRight = peakPoint && peakPoint.x > CHART_VIEWBOX_WIDTH / 2;
  const tickLabels = ticks.map(({ value, y }) => ({
    value,
    y,
    label: formatTokenCount(value, locale, unit),
  }));
  const showActiveAssumedPricing = activePoint
    ? shouldShowAssumedPricing(
        activePoint.assumedPricing,
        activePoint.pricingIncomplete,
        isDateRange
      )
    : false;
  const showActiveTotal = !showTokenSources || (activePoint?.sources.length ?? 0) > 1;
  const showActiveBreakdown = showActiveTotal || activePoint?.hasLocalBreakdown;
  const costLabel = showTokenSources
    ? t('overview.trendLocalEstimatedCost')
    : t('overview.estimatedCost');
  const getBreakdownLabel = (field: string): string =>
    showTokenSources ? t('overview.trendLocalField', { field }) : field;
  const path = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`)
    .join(' ');
  const showArea = points.length > 1;
  const area = showArea
    ? `${path} L${CHART_RIGHT},${CHART_BASELINE} L${CHART_LEFT},${CHART_BASELINE} Z`
    : '';
  const axisPoints = getTrendAxisPoints(points, isDateRange);
  const lastPoint = points.at(-1);

  return (
    <div className="trend-chart">
      <div className="trend-axis-gutter" aria-hidden="true">
        {tickLabels.map(({ value, label }) => (
          <span key={value}>{label}</span>
        ))}
      </div>
      <div className="trend-chart-plot">
        <svg role="group" aria-label={t('overview.tokenTrendChart')}>
          {/* 数据点和日期跟随折线定位，同时保持固定的像素尺寸。 */}
          <svg
            width="100%"
            height="100%"
            viewBox={CHART_VIEWBOX}
            preserveAspectRatio="none"
            overflow="visible"
            aria-hidden="true"
          >
            {ticks.map(({ value, y }) => (
              <line
                key={value}
                className="trend-grid-line"
                x1={CHART_LEFT}
                x2={CHART_RIGHT}
                y1={y}
                y2={y}
              />
            ))}
            <g key={filterKey} className={rangeMotionClass}>
              {area ? <path className="trend-area" d={area} /> : null}
              {path ? <path className="trend-line" d={path} /> : null}
            </g>
            {activePoint ? (
              <line
                className="trend-guide"
                x1={activePoint.x}
                x2={activePoint.x}
                y1={activePoint.y}
                y2={CHART_BASELINE}
              />
            ) : null}
          </svg>
          <g className="trend-y-axis" aria-hidden="true">
            {tickLabels.map(({ value, y, label }) => (
              <text
                key={value}
                x={toChartPercentage(CHART_LEFT, CHART_VIEWBOX_WIDTH)}
                y={toChartPercentage(y, CHART_VIEWBOX_HEIGHT)}
                dx={-CHART_AXIS_LABEL_GAP}
                textAnchor="end"
                dominantBaseline="middle"
              >
                {label}
              </text>
            ))}
          </g>
          <g key={filterKey} className={rangeMotionClass} aria-hidden="true">
            {points.map(({ day, x, y }) => {
              const active = day.date === activeDate;
              return (
                <circle
                  key={day.date}
                  className={active ? 'trend-point active' : 'trend-point'}
                  cx={toChartPercentage(x, CHART_VIEWBOX_WIDTH)}
                  cy={toChartPercentage(y, CHART_VIEWBOX_HEIGHT)}
                  r={active ? ACTIVE_POINT_RADIUS : INACTIVE_POINT_RADIUS}
                />
              );
            })}
          </g>
          {points.map((point) => {
            const x = toChartPercentage(point.x, CHART_VIEWBOX_WIDTH);
            const y = toChartPercentage(point.y, CHART_VIEWBOX_HEIGHT);
            const showAssumed = shouldShowAssumedPricing(
              point.assumedPricing,
              point.pricingIncomplete,
              isDateRange
            );
            const pricingState = [
              point.pricingIncomplete ? t('overview.pricingState') : '',
              showAssumed ? t('overview.assumedPricingState') : '',
            ].join('');
            const cost = formatUsd(point.cost, locale);
            const pricingDetails = [
              pricingState,
              point.conditionalPricing ? tBudgets('pricing.qualityTitle') : '',
            ]
              .filter(Boolean)
              .join(' · ');
            const sourceDetails = [...point.sources];
            if (sourceDetails.length > 1) {
              sourceDetails.unshift(
                t('overview.trendDisplayedTotal', {
                  tokens: formatNumber(getTrendTokenTotal(point.day), locale),
                })
              );
            }
            if (showTokenSources && point.hasLocalBreakdown) {
              sourceDetails.push(
                t('overview.trendLocalCostDetails', { cost, pricingState: pricingDetails })
              );
            }
            const ariaLabel = showTokenSources
              ? t('overview.activityDayDetails', {
                  date: point.dateLabel,
                  details:
                    sourceDetails.join(t('overview.activityDetailSeparator')) ||
                    t('overview.activityNoRecord'),
                })
              : t('overview.trendPoint', {
                  date: point.dateLabel,
                  tokens: formatNumber(point.day.totalTokens, locale),
                  cost,
                  pricingState: pricingDetails,
                });

            return (
              <circle
                key={point.day.date}
                className="trend-hit-target"
                cx={x}
                cy={y}
                r={TREND_HIT_RADIUS}
                tabIndex={0}
                role="img"
                aria-label={ariaLabel}
                onMouseEnter={() => setActiveDate(point.day.date)}
                onMouseLeave={() => setActiveDate(null)}
                onFocus={() => setActiveDate(point.day.date)}
                onBlur={() => setActiveDate(null)}
              />
            );
          })}
          {peakPoint ? (
            <text
              className="trend-peak-label"
              x={toChartPercentage(peakPoint.x, CHART_VIEWBOX_WIDTH)}
              y={toChartPercentage(peakPoint.y, CHART_VIEWBOX_HEIGHT)}
              dx={alignPeakRight ? -CHART_PEAK_LABEL_OFFSET_X : CHART_PEAK_LABEL_OFFSET_X}
              dy={-CHART_PEAK_LABEL_OFFSET_Y}
              textAnchor={alignPeakRight ? 'end' : 'start'}
              aria-hidden="true"
            >
              {formatTokenCount(peakTokens, locale, unit)}
            </text>
          ) : null}
          <g className="trend-x-axis">
            {axisPoints.map((point) => {
              const axisDate =
                point === lastPoint ? (point.day.endDate ?? point.day.date) : point.day.date;
              return (
                <text
                  key={point.day.date}
                  x={toChartPercentage(point.x, CHART_VIEWBOX_WIDTH)}
                  y={toChartPercentage(CHART_DATE_LABEL_Y, CHART_VIEWBOX_HEIGHT)}
                  textAnchor="middle"
                >
                  {axisDate.slice(DATE_LABEL_START_INDEX)}
                </text>
              );
            })}
          </g>
        </svg>
        {activePoint ? (
          <div
            className={`trend-tooltip ${activePoint.placement}`}
            style={getTooltipStyle(activePoint)}
            aria-hidden="true"
          >
            <strong>{activePoint.dateLabel}</strong>
            {activePoint.sources.map((source) => (
              <div key={source}>{source}</div>
            ))}
            {activePoint.hasLocalBreakdown ? (
              <div className="trend-tooltip-cost">
                <span>{costLabel}</span>
                <b>{formatUsd(activePoint.cost, locale)}</b>
              </div>
            ) : null}
            {activePoint.pricingIncomplete ? (
              <span className="pricing-incomplete-label">{t('overview.pricingIncomplete')}</span>
            ) : null}
            {showActiveAssumedPricing ? (
              <span className="pricing-assumed-label">{t('overview.assumedPricing')}</span>
            ) : null}
            {activePoint.conditionalPricing ? (
              <span>{tBudgets('pricing.qualityTitle')}</span>
            ) : null}
            {showActiveBreakdown ? (
              <dl>
                {showActiveTotal ? (
                  <div>
                    <dt>{t('overview.total')}</dt>
                    <dd>{formatNumber(getTrendTokenTotal(activePoint.day), locale)}</dd>
                  </div>
                ) : null}
                {activePoint.hasLocalBreakdown ? (
                  <>
                    <div className="input">
                      <dt>{getBreakdownLabel(t('overview.input'))}</dt>
                      <dd>{formatNumber(activePoint.day.inputTokens, locale)}</dd>
                    </div>
                    <div className="output">
                      <dt>{getBreakdownLabel(t('overview.output'))}</dt>
                      <dd>{formatNumber(activePoint.day.outputTokens, locale)}</dd>
                    </div>
                    <div className="cached">
                      <dt>{getBreakdownLabel(t('overview.cached'))}</dt>
                      <dd>{formatNumber(activePoint.day.cachedInputTokens, locale)}</dd>
                    </div>
                  </>
                ) : null}
              </dl>
            ) : activePoint.sources.length === 0 ? (
              <span>{t('overview.activityNoRecord')}</span>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
};

const ActivityGrid: React.FC<ActivityGridProps> = ({
  days,
  accountDays,
  period,
  anchorDate,
  sessionCount,
}) => {
  const { unit } = useTokenDisplay();
  const { t, i18n } = useTranslation('analytics');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [showFullWindow, setShowFullWindow] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const gridId = useId();
  const range = typeof period === 'string' ? undefined : period;
  const shouldAnchorEnd = range !== undefined || showFullWindow;
  // 日历使用 UTC 保留日期键的自然日语义；格式化器随组件卸载释放，语言变化时重建。
  const dateFormatters = useMemo(
    () => ({
      day: new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }),
      month: new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }),
    }),
    [locale]
  );
  const cells = useMemo(() => {
    const labelLocalSource = (accountDays?.length ?? 0) > 0;
    return buildActivityCells(days, period, anchorDate, showFullWindow, accountDays).map((cell) => {
      const formattedDate = cell.inPeriod ? formatActivityDate(cell.date, dateFormatters.day) : '';
      const formattedTokens = cell.inPeriod ? formatNumber(cell.tokens, locale) : '';
      const details: string[] = [];
      if (labelLocalSource && cell.localTokens !== undefined) {
        details.push(
          t('overview.activityLocal', { tokens: formatNumber(cell.localTokens, locale) })
        );
      }
      if (cell.accountTokens !== undefined) {
        details.push(
          t('overview.activityAccount', { tokens: formatNumber(cell.accountTokens, locale) })
        );
      }
      if (
        labelLocalSource &&
        cell.inPeriod &&
        cell.localTokens === undefined &&
        cell.accountTokens === undefined
      ) {
        details.push(t('overview.activityNoRecord'));
      }
      const label =
        details.length > 0
          ? t('overview.activityDayDetails', {
              date: formattedDate,
              details: details.join(t('overview.activityDetailSeparator')),
            })
          : t('overview.activityDay', { date: formattedDate, tokens: formattedTokens });
      return { ...cell, formattedDate, formattedTokens, label, details };
    });
  }, [days, accountDays, period, anchorDate, showFullWindow, locale, dateFormatters, t]);
  const monthLabels = useMemo(
    () =>
      new Map(
        buildActivityMonthLabels(cells).map(({ date, weekIndex }) => [
          weekIndex,
          formatActivityDate(date, dateFormatters.month),
        ])
      ),
    [cells, dateFormatters]
  );
  const lastCell = cells.at(-1);
  const selectedDays = useMemo(() => cells.filter((cell) => cell.inPeriod), [cells]);
  const weekDays = selectedDays.slice(-WEEK_SUMMARY_DAYS);
  const isShortRange = selectedDays.length <= WEEK_SUMMARY_DAYS;
  const showCalendar = showFullWindow || !isShortRange;
  const weekLabel = t(isShortRange ? 'overview.selectedWeek' : 'overview.lastSelectedDays');
  const formatRange = useMemo(() => createCalendarDateRangeFormatter(locale, 'compact'), [locale]);
  const firstDay = weekDays[0];
  const lastDay = weekDays.at(-1);
  const weekRange =
    firstDay && lastDay ? formatRange({ startDate: firstDay.date, endDate: lastDay.date }) : '';
  const weekCount = (lastCell?.weekIndex ?? -1) + 1;
  const visibleEndDate = lastCell?.date;
  const showWindowToggle = showFullWindow || weekCount < ACTIVITY_WEEK_COUNT;
  const showingSelectedCalendar = showWindowToggle && !showFullWindow;
  const activeCell = cells.find(({ date, inPeriod }) => inPeriod && date === activeDate);
  const clippedRange = range ? getClippedActivityRange(range) : undefined;
  useEffect(() => {
    const scroll = scrollRef.current;
    if (shouldAnchorEnd && scroll) {
      // 窄窗口优先呈现用户所选的结束周，较早的自然周仍可横向浏览。
      scroll.scrollLeft = scroll.scrollWidth;
    }
  }, [shouldAnchorEnd, weekCount, visibleEndDate]);

  return (
    <article className="panel activity-panel">
      <div className="panel-heading compact">
        <div>
          <h3>{t('overview.activity')}</h3>
          {sessionCount !== undefined ? (
            <p className="visually-hidden">
              {t('overview.sessionsScanned', { count: sessionCount })}
            </p>
          ) : null}
          {clippedRange ? (
            <p>
              {t('overview.activityVisibleRange', {
                range: createCalendarDateRangeFormatter(locale)(clippedRange),
              })}
            </p>
          ) : null}
        </div>
        {showWindowToggle ? (
          <button
            className="secondary-button activity-window-toggle"
            type="button"
            aria-controls={gridId}
            aria-expanded={showFullWindow}
            onClick={() => setShowFullWindow((visible) => !visible)}
          >
            {showFullWindow
              ? t('overview.activityCollapseWeeks', { count: ACTIVITY_WEEK_COUNT })
              : t('overview.activityShowWeeks', { count: ACTIVITY_WEEK_COUNT })}
            <ChevronDown size={ICON_SIZE_SMALL} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="activity-week-summary" role="group" aria-label={weekLabel}>
        <div className="activity-week-caption">
          <strong>{weekLabel}</strong>
          <span>{weekRange}</span>
        </div>
        <div className="activity-week-days">
          {weekDays.map((cell) => {
            const summaryTokens = formatTokenCount(cell.tokens, locale, unit);
            const showExactTokens =
              cell.details.length === 0 && summaryTokens !== cell.formattedTokens;
            const tooltipLabel =
              cell.details.length > 0
                ? cell.label
                : t('overview.activityDay', { date: cell.formattedDate, tokens: summaryTokens });
            return (
              <span
                className="activity-week-day"
                key={cell.date}
                role="img"
                tabIndex={0}
                aria-label={cell.label}
              >
                <span>{formatNumber(Number(cell.date.split('-')[2]), locale)}</span>
                <i className={`activity-cell level-${cell.level}`} aria-hidden="true" />
                <span className="activity-week-tip" aria-hidden="true">
                  {tooltipLabel}
                  {showExactTokens ? (
                    <span>{t('overview.activityTokens', { tokens: cell.formattedTokens })}</span>
                  ) : null}
                </span>
              </span>
            );
          })}
        </div>
        <div className="activity-legend" aria-label={t('overview.activityLegend')}>
          <span>{t('overview.activityLess')}</span>
          {Array.from({ length: 5 }, (_, level) => (
            <i key={level} className={`activity-cell level-${level}`} aria-hidden="true" />
          ))}
          <span>{t('overview.activityMore')}</span>
        </div>
      </div>
      <div className="activity-history" id={gridId} hidden={!showCalendar}>
        <div className="activity-history-heading">
          <strong>
            {showingSelectedCalendar
              ? t('overview.selectedPeriod')
              : t('overview.historyWeeks', { count: ACTIVITY_WEEK_COUNT })}
          </strong>
          <span>
            <i className="activity-cell outside-period" />
            {t('overview.outsidePeriod')}
          </span>
        </div>
        <div className="activity-calendar-scroll" ref={scrollRef}>
          {showCalendar ? (
            <div
              className="activity-calendar"
              style={{ '--activity-week-count': weekCount } as React.CSSProperties}
            >
              <div className="activity-months" aria-hidden="true">
                {Array.from({ length: weekCount }, (_, weekIndex) => {
                  const monthDate = monthLabels.get(weekIndex);
                  return <span key={weekIndex}>{monthDate ?? ''}</span>;
                })}
              </div>
              <div className="activity-wrap">
                <div className="activity-labels" aria-hidden="true">
                  <span className="monday">{t('overview.weekday.monday')}</span>
                  <span className="wednesday">{t('overview.weekday.wednesday')}</span>
                  <span className="friday">{t('overview.weekday.friday')}</span>
                </div>
                <div
                  className="activity-grid"
                  role="group"
                  aria-label={t('overview.activityCalendar')}
                  data-day-count={cells.length}
                  data-week-count={weekCount}
                >
                  {cells.map((cell) => {
                    const active = activeDate === cell.date;

                    return (
                      <span key={cell.date} className="activity-cell-slot">
                        {cell.isFuture ? (
                          <span className="activity-cell future" aria-hidden="true" />
                        ) : cell.inPeriod ? (
                          <span
                            className={`activity-cell level-${cell.level}${active ? ' active' : ''}`}
                            role="img"
                            tabIndex={0}
                            aria-label={cell.label}
                            data-testid={`activity-day-${cell.date}`}
                            onMouseEnter={() => setActiveDate(cell.date)}
                            onMouseLeave={() => setActiveDate(null)}
                            onFocus={() => setActiveDate(cell.date)}
                            onBlur={() => setActiveDate(null)}
                          />
                        ) : (
                          <span className="activity-cell outside-period" aria-hidden="true" />
                        )}
                      </span>
                    );
                  })}
                </div>
                {activeCell ? (
                  <span
                    className="activity-tooltip"
                    style={
                      {
                        '--activity-tooltip-week': activeCell.weekIndex,
                        '--activity-tooltip-weekday': activeCell.weekday,
                      } as React.CSSProperties
                    }
                    role="tooltip"
                  >
                    <strong>{activeCell.formattedDate}</strong>
                    {activeCell.details.length > 0 ? (
                      activeCell.details.map((detail) => <span key={detail}>{detail}</span>)
                    ) : (
                      <span>
                        {t('overview.activityTokens', { tokens: activeCell.formattedTokens })}
                      </span>
                    )}
                  </span>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </article>
  );
};

const Overview: React.FC<OverviewProps> = ({
  summary: localSummary,
  accountActivity,
  pricing,
  unknownModelPricing,
  period,
  scannedAt,
  overviewDateFilter,
  periodDateRange,
}) => {
  const { t, i18n } = useTranslation('analytics');
  const { t: tCommon } = useTranslation('common');
  const { unit } = useTokenDisplay();
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const formatRange = useMemo(() => createCalendarDateRangeFormatter(locale, 'compact'), [locale]);
  const hasLocalUsage = localSummary !== undefined;
  const summary = localSummary ?? EMPTY_SUMMARY;
  const accountTotal = accountActivity?.lifetimeTokens ?? null;
  const accountDays = accountActivity?.days ?? EMPTY_ACCOUNT_DAYS;
  const showActivity = hasLocalUsage || accountDays.length > 0;
  const accountTotalValue =
    accountTotal === null ? undefined : formatTokenCount(accountTotal, locale, unit);
  const totalTokenLabel = t('overview.totalTokens');
  const localTokenLabel = t('overview.localTokens');
  const dateRange = overviewDateFilter?.range ?? periodDateRange;
  const [openedDate] = useState(() => getLocalDateKey(new Date().toISOString()));
  const anchorDate =
    overviewDateFilter?.today ??
    periodDateRange?.endDate ??
    scannedAt?.slice(0, ISO_DATE_LENGTH) ??
    openedDate;
  const trendRange = useMemo(
    () => dateRange ?? getAccountTrendRange(period, summary.byDay, accountDays, anchorDate),
    [dateRange, period, summary.byDay, accountDays, anchorDate]
  );
  const filterKey = getOverviewFilterKey(period, dateRange);
  const trendFilterKey = getOverviewFilterKey(period, trendRange);
  const trend = useMemo(
    () => (trendRange ? buildOverviewTrendBuckets(summary.byDay, trendRange) : null),
    [trendRange, summary.byDay]
  );
  const days = useMemo<OverviewTrendDay[]>(
    () =>
      trend
        ? addAccountTrendFallback(trend.buckets, summary.byDay, accountDays)
        : summary.byDay.slice(-TREND_HISTORY_DAYS),
    [trend, summary.byDay, accountDays]
  );
  const accountSupplementTokens = days.reduce<number | undefined>(
    (total, { accountFallbackTokens }) => {
      return accountFallbackTokens === undefined ? total : (total ?? 0) + accountFallbackTokens;
    },
    undefined
  );
  const hasAccountTrend = accountSupplementTokens !== undefined;
  const showTrend = hasLocalUsage || hasAccountTrend;
  const trendLegend = hasAccountTrend
    ? t(hasLocalUsage ? 'overview.trendLocalAccountTokens' : 'overview.trendAccountTokens')
    : accountActivity
      ? localTokenLabel
      : totalTokenLabel;
  const { totalCost, dailyCosts } = useMemo(() => {
    if (!trend || (!overviewDateFilter && trend.daysPerPoint === 1)) {
      return buildOverviewCostEstimates(summary.sessions, pricing, unknownModelPricing);
    }

    return buildOverviewCostEstimates(summary.sessions, pricing, unknownModelPricing, (session) =>
      trend.bucketStartByDay.get(getLocalDateKey(session.startedAt))
    );
  }, [summary.sessions, pricing, trend, overviewDateFilter, unknownModelPricing]);
  const pricingIncomplete = totalCost.unpricedTokens > 0;
  const showAssumedPricing = shouldShowAssumedPricing(
    totalCost.assumedTokens > 0,
    pricingIncomplete,
    overviewDateFilter !== undefined
  );
  const pricingDetails = [];
  if (pricingIncomplete) {
    pricingDetails.push(
      t('overview.pricingIncomplete'),
      t('overview.unpricedTokens', {
        tokens: formatTokenCount(totalCost.unpricedTokens, locale, unit),
      })
    );
  }
  if (showAssumedPricing) {
    pricingDetails.push(
      t('overview.assumedPricing'),
      t('overview.assumedTokens', {
        tokens: formatTokenCount(totalCost.assumedTokens, locale, unit),
      })
    );
  }
  const costDetail =
    pricingDetails.length > 0
      ? pricingDetails.join(' · ')
      : t('overview.tokensPriced', {
          tokens: formatTokenCount(summary.totals.totalTokens, locale, unit),
        });
  const cachePercentage = getCachePercentage(
    summary.totals.inputTokens,
    summary.totals.cachedInputTokens
  );
  const showPeriodTokens = hasLocalUsage || hasAccountTrend;
  const showAccountCardContext = hasAccountTrend || accountTotalValue !== undefined;
  const periodTokenValue = showPeriodTokens
    ? formatTokenCount(summary.totals.totalTokens + (accountSupplementTokens ?? 0), locale, unit)
    : accountTotalValue;
  let tokenCardLabel: string = t('overview.accountTotal');
  const tokenCardDetails: string[] = [];
  if (hasAccountTrend) {
    tokenCardLabel = t(hasLocalUsage ? 'overview.periodTokens' : 'overview.accountPeriodTokens');
    if (hasLocalUsage) {
      tokenCardDetails.push(
        t('overview.periodTokenSources', {
          local: formatTokenCount(summary.totals.totalTokens, locale, unit),
          account: formatTokenCount(accountSupplementTokens, locale, unit),
        })
      );
    }
  } else if (hasLocalUsage) {
    tokenCardLabel = showAccountCardContext ? localTokenLabel : totalTokenLabel;
  }
  if (showPeriodTokens && accountTotalValue !== undefined) {
    tokenCardDetails.push(t('overview.accountTotalDetail', { tokens: accountTotalValue }));
  }
  const tokenCard =
    periodTokenValue !== undefined ? (
      <MetricCard
        label={tokenCardLabel}
        value={periodTokenValue}
        detail={
          hasLocalUsage
            ? t(showAccountCardContext ? 'overview.localFromCache' : 'overview.fromCache', {
                percent: cachePercentage,
              })
            : undefined
        }
        extraDetails={tokenCardDetails}
        icon={LockKeyhole}
        emphasis="default"
      />
    ) : null;
  const rangeLabel = dateRange ? formatRange(dateRange) : tCommon('toolbar.total');
  const daysPerPoint = trend?.daysPerPoint ?? 1;
  const granularity =
    daysPerPoint === 1
      ? t('overview.trendGranularity.daily')
      : t('overview.trendGranularity.grouped', { days: formatNumber(daysPerPoint, locale) });

  return (
    <section className="page-stack page-stack--overview">
      <div className="overview-heading">
        <PageHeader
          title={tCommon('navigation.overview')}
          actions={
            <span
              className="overview-period"
              title={
                overviewDateFilter
                  ? t('overview.dateRangeSummary', { range: rangeLabel })
                  : undefined
              }
            >
              <CalendarDays size={ICON_SIZE_SMALL} aria-hidden="true" />
              {rangeLabel}
            </span>
          }
        />
      </div>
      <div className="overview-grid">
        {hasLocalUsage ? (
          <div className="overview-summary">
            <OverviewMetricGrid key={`${filterKey}:${locale}`}>
              <MetricCard
                label={t('overview.totalCost')}
                value={formatUsd(totalCost.pricedCostUsd, locale)}
                detail={costDetail}
                icon={Coins}
                emphasis="featured"
              />
              {tokenCard}
              <MetricCard
                label={t(
                  showAccountCardContext ? 'overview.localOutputTokens' : 'overview.linesChanged'
                )}
                value={formatTokenCount(summary.totals.outputTokens, locale, unit)}
                detail={t('overview.reasoning', {
                  tokens: formatTokenCount(summary.totals.reasoningOutputTokens, locale, unit),
                })}
                icon={FileCode2}
                emphasis="default"
              />
              <MetricCard
                label={t(showAccountCardContext ? 'overview.localSessions' : 'overview.sessions')}
                value={formatNumber(summary.sessions.length, locale)}
                detail={t('overview.projects', {
                  count: summary.byProject.length,
                })}
                icon={MessageSquareText}
                emphasis="default"
              />
            </OverviewMetricGrid>

            <PricingQualityNotice quality={totalCost} layout="banner" />
          </div>
        ) : tokenCard ? (
          <div className="overview-summary">
            <OverviewMetricGrid key={locale}>{tokenCard}</OverviewMetricGrid>
          </div>
        ) : null}
        {showTrend ? (
          <article className="panel chart-panel">
            <div className="panel-heading compact">
              <h3>{t('overview.tokenUsageTrend')}</h3>
              <div className="overview-trend-meta">
                <p>{granularity}</p>
                <div className="chart-legend">
                  <span>
                    <i aria-hidden="true" />
                    {trendLegend}
                  </span>
                </div>
              </div>
            </div>
            <TrendChart
              days={days}
              dailyCosts={dailyCosts}
              filterKey={trendFilterKey}
              showTokenSources={hasAccountTrend}
            />
          </article>
        ) : null}

        {showActivity ? (
          <ActivityGrid
            key={`activity:${filterKey}`}
            days={summary.byDay}
            accountDays={accountDays}
            period={dateRange ?? period}
            anchorDate={anchorDate}
            sessionCount={localSummary?.sessions.length}
          />
        ) : null}
      </div>
    </section>
  );
};

export default Overview;
