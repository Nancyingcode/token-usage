/**
 * @file Cache efficiency detail card
 * @description Displays cache composition and keyboard-accessible daily cache-rate details.
 */

import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { resolveRendererLocale } from '../i18n';
import type { CacheEfficiency, CacheEfficiencyDay } from '../utils/cacheEfficiency';
import {
  createCalendarDateRangeFormatter,
  formatNumber,
  formatTokenCount,
  formatPercent,
} from '../utils/formatters';

interface CacheEfficiencyCardProps {
  efficiency: CacheEfficiency;
}

interface TrendPoint {
  day: CacheEfficiencyDay;
  x: number;
  y: number;
}

const PERCENT_SCALE = 100;
const DAY_CENTER_OFFSET = 0.5;
const MAX_DATE_LABELS = 5;
const CACHE_TREND_MIDDLE_PERCENTAGE = 50;
const CACHE_TREND_GRID_PERCENTAGES = [PERCENT_SCALE, CACHE_TREND_MIDDLE_PERCENTAGE, 0];

const buildTrendSegments = (points: TrendPoint[]): TrendPoint[][] => {
  const segments: TrendPoint[][] = [];

  points.forEach((point, index) => {
    if (point.day.percentage === null) {
      return;
    }

    const currentSegment = segments.at(-1);
    const previousPoint = points[index - 1];

    if (!currentSegment || previousPoint?.day.percentage === null) {
      segments.push([point]);
      return;
    }

    currentSegment.push(point);
  });

  return segments;
};

const buildSegmentPath = (segment: TrendPoint[]): string =>
  segment.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'}${x},${y}`).join(' ');

const CacheEfficiencyCard: React.FC<CacheEfficiencyCardProps> = ({ efficiency }) => {
  const { t, i18n } = useTranslation('analytics');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const { unit } = useTokenDisplay();
  const formatDateRange = React.useMemo(
    () => createCalendarDateRangeFormatter(locale, 'compact'),
    [locale]
  );
  const formatDate = (date: string): string => formatDateRange({ startDate: date, endDate: date });
  const chartDescriptionId = useId();
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const cachedPercentage = efficiency.percentage ?? 0;
  const uncachedPercentage = efficiency.percentage === null ? 0 : PERCENT_SCALE - cachedPercentage;
  const activeDay = efficiency.days.find(({ date }) => date === activeDate) ?? null;
  const hasTrend = efficiency.inputTokens > 0 && efficiency.days.length > 0;
  const points = efficiency.days.map((day, index) => ({
    day,
    x: ((index + DAY_CENTER_OFFSET) / efficiency.days.length) * PERCENT_SCALE,
    y: PERCENT_SCALE - (day.percentage ?? 0),
  }));
  const segments = buildTrendSegments(points);
  const axisPoints =
    points.length <= MAX_DATE_LABELS
      ? points
      : Array.from(
          { length: MAX_DATE_LABELS },
          (_, index) => points[Math.round((index * (points.length - 1)) / (MAX_DATE_LABELS - 1))]
        );

  const formatRate = (percentage: number | null): string =>
    percentage === null ? '—' : formatPercent(percentage, locale);
  const getDayLabel = (day: CacheEfficiencyDay): string =>
    t(
      day.percentage === null
        ? 'performance.cacheDayUnavailableLabel'
        : 'performance.cacheDayLabel',
      {
        date: formatDate(day.date),
        rate: formatRate(day.percentage),
        cached: formatNumber(day.cachedInputTokens, locale),
        uncached: formatNumber(day.uncachedInputTokens, locale),
        total: formatNumber(day.inputTokens, locale),
      }
    );

  return (
    <article className="panel perf-card cache-efficiency-card">
      <div className="performance-cache-summary" data-testid="cache-summary">
        <div className="cache-efficiency-heading">
          <h3>{t('performance.cacheHitRate')}</h3>
          <p>{t('performance.cacheDefinition')}</p>
        </div>

        {efficiency.hasInconsistentData ? (
          <div className="cache-efficiency-warning" role="status">
            <strong>{t('performance.cacheInconsistentTitle')}</strong>
            <span>{t('performance.cacheInconsistentDescription')}</span>
          </div>
        ) : null}

        <div
          className="cache-composition-track"
          role="img"
          aria-label={t('performance.cacheCompositionLabel', {
            cached: formatTokenCount(efficiency.cachedInputTokens, locale, unit),
            cachedRate: formatRate(efficiency.percentage),
            uncached: formatTokenCount(efficiency.uncachedInputTokens, locale, unit),
            uncachedRate: formatRate(efficiency.percentage === null ? null : uncachedPercentage),
          })}
        >
          {efficiency.percentage === null ? (
            <strong className="cache-composition-empty" data-testid="cache-rate">
              —
            </strong>
          ) : (
            <>
              <span
                className="cache-composition-cached"
                data-testid="cache-composition-cached"
                style={{ width: `${cachedPercentage}%` }}
              >
                <strong data-testid="cache-rate">{formatRate(cachedPercentage)}</strong>
              </span>
              <span
                className="cache-composition-uncached"
                style={{ width: `${uncachedPercentage}%` }}
              >
                <strong>{formatRate(uncachedPercentage)}</strong>
              </span>
            </>
          )}
        </div>
        <ul className="performance-cache-legend" aria-label={t('performance.cacheLegendLabel')}>
          <li className="cached">
            <span>{t('performance.cachedInput')}</span>
            <strong>{formatTokenCount(efficiency.cachedInputTokens, locale, unit)}</strong>
          </li>
          <li className="uncached">
            <span>{t('performance.uncachedInput')}</span>
            <strong>{formatTokenCount(efficiency.uncachedInputTokens, locale, unit)}</strong>
          </li>
          <li className="total">
            <span>{t('performance.totalInput')}</span>
            <strong>{formatTokenCount(efficiency.inputTokens, locale, unit)}</strong>
          </li>
        </ul>
      </div>

      <figure className="cache-trend" aria-labelledby={chartDescriptionId}>
        <figcaption id={chartDescriptionId}>
          <strong>{t('performance.cacheDailyTrend')}</strong>
          <span className="visually-hidden">{t('performance.cacheTrendDescription')}</span>
        </figcaption>

        {hasTrend ? (
          <div className="cache-trend-scroll">
            <div className="cache-trend-plot">
              <svg
                className="performance-cache-plot"
                role="group"
                aria-label={t('performance.cacheDailyTrend')}
              >
                {CACHE_TREND_GRID_PERCENTAGES.map((percentage) => {
                  const y = `${PERCENT_SCALE - percentage}%`;

                  return (
                    <g key={percentage} className="cache-trend-grid" aria-hidden="true">
                      <line x1="0" x2="100%" y1={y} y2={y} />
                      <text x={0} y={y} dx={-8} dominantBaseline="middle" textAnchor="end">
                        {formatPercent(percentage, locale)}
                      </text>
                    </g>
                  );
                })}

                <svg
                  width="100%"
                  height="100%"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  overflow="visible"
                  aria-hidden="true"
                >
                  {segments.map((segment) => (
                    <path
                      key={segment[0]?.day.date}
                      className="cache-trend-line"
                      d={buildSegmentPath(segment)}
                      vectorEffect="non-scaling-stroke"
                    />
                  ))}
                </svg>

                {points.map(({ day, x, y }) => {
                  const unavailable = day.percentage === null;

                  return (
                    <g key={day.date}>
                      <circle
                        className={`cache-trend-point${unavailable ? ' unavailable' : ''}`}
                        cx={`${x}%`}
                        cy={`${y}%`}
                        r={3.5}
                        aria-hidden="true"
                      />
                      <circle
                        className="cache-trend-target"
                        cx={`${x}%`}
                        cy={`${y}%`}
                        r={13}
                        role="img"
                        tabIndex={0}
                        aria-label={getDayLabel(day)}
                        data-cache-percentage={day.percentage ?? 'unavailable'}
                        data-testid={`cache-day-${day.date}`}
                        onMouseEnter={() => setActiveDate(day.date)}
                        onMouseLeave={() => setActiveDate(null)}
                        onFocus={() => setActiveDate(day.date)}
                        onBlur={() => setActiveDate(null)}
                      />
                    </g>
                  );
                })}
                {axisPoints.map(({ day, x }) => (
                  <text
                    key={day.date}
                    className="performance-cache-date"
                    x={`${x}%`}
                    y="100%"
                    dy={22}
                    textAnchor="middle"
                    aria-hidden="true"
                  >
                    {formatDate(day.date)}
                  </text>
                ))}
              </svg>

              {activeDay ? (
                <div className="cache-trend-tooltip" role="tooltip">
                  <strong>{formatDate(activeDay.date)}</strong>
                  <span>{formatRate(activeDay.percentage)}</span>
                  <dl>
                    <div>
                      <dt>{t('performance.cachedInput')}</dt>
                      <dd>{formatNumber(activeDay.cachedInputTokens, locale)}</dd>
                    </div>
                    <div>
                      <dt>{t('performance.uncachedInput')}</dt>
                      <dd>{formatNumber(activeDay.uncachedInputTokens, locale)}</dd>
                    </div>
                    <div>
                      <dt>{t('performance.totalInput')}</dt>
                      <dd>{formatNumber(activeDay.inputTokens, locale)}</dd>
                    </div>
                  </dl>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="cache-trend-empty">{t('performance.cacheNoInput')}</p>
        )}
      </figure>
    </article>
  );
};

export default CacheEfficiencyCard;
