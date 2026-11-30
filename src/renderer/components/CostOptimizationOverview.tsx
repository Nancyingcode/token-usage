/**
 * @file 成本优化总览
 * @description 汇总当前费用、定价覆盖、预测、异常和保守节省建议。
 */
import React from 'react';
import {
  ArrowUpRight,
  Box,
  CalendarDays,
  Coins,
  Layers,
  PiggyBank,
  TriangleAlert,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CostOptimizationSnapshot } from '../../shared/costOptimizationTypes';
import { ICON_SIZE_LARGE, ICON_SIZE_MEDIUM } from '../constants/ui';
import { resolveRendererLocale } from '../i18n';
import {
  createCalendarDateRangeFormatter,
  formatNumber,
  formatPercent,
  formatUsd,
} from '../utils/formatters';
import CostForecastSummary from './CostForecastSummary';
import { PricingQualityNotice } from './PricingQualityNotice';

interface CostOptimizationOverviewProps {
  snapshot: CostOptimizationSnapshot;
}

const OVERVIEW_RECOMMENDATION_LIMIT = 3;
const OVERVIEW_ANOMALY_LIMIT = 2;
const RECOMMENDATION_ICONS = {
  'model-substitution': Box,
  'cache-improvement': Layers,
  'anomaly-recovery': TriangleAlert,
};

const CostOptimizationOverview: React.FC<CostOptimizationOverviewProps> = ({ snapshot }) => {
  const { t, i18n } = useTranslation('costOptimization');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const formatDay = React.useMemo(
    () => createCalendarDateRangeFormatter(locale, 'compact'),
    [locale]
  );
  const coverage = snapshot.coverage.conditionPercentage ?? snapshot.coverage.percentage;
  const pricingCoverageReady = coverage >= snapshot.settings.minimumPricingCoveragePercentage;
  const fullyUnpriced =
    snapshot.coverage.unpricedTokens > 0 && snapshot.coverage.pricedTokens === 0;
  const currentCost = fullyUnpriced
    ? t('overview.pricingRequired')
    : formatUsd(snapshot.currentCostUsd, locale);
  const forecast = snapshot.forecast;
  const forecastReady = forecast.kind === 'ready';
  let forecastValue: string;
  let forecastMethod: string;
  if (forecastReady) {
    forecastValue = formatUsd(forecast.periodEndProjectedCostUsd, locale);
    forecastMethod = t(`overview.method.${forecast.method}`);
  } else if (forecast.kind === 'pricing-incomplete') {
    forecastValue = t('overview.pricingRequired');
    forecastMethod = t('forecast.pricingIncomplete');
  } else {
    forecastValue = t('overview.insufficientHistory');
    forecastMethod = t('overview.needsHistory', { count: forecast.requiredHistoryDays });
  }
  const savingsValue = pricingCoverageReady
    ? formatUsd(snapshot.conservativeSavingsUsd, locale)
    : t('overview.pricingRequired');
  const recommendations = snapshot.recommendations.slice(0, OVERVIEW_RECOMMENDATION_LIMIT);
  const anomalies = [...snapshot.anomalies]
    .sort((first, second) => second.occurredAt.localeCompare(first.occurredAt))
    .slice(0, OVERVIEW_ANOMALY_LIMIT);

  return (
    <div className="cost-optimization-overview">
      <section className="cost-optimization-metric-grid" aria-label={t('overview.metrics')}>
        <article className="metric-card metric-card--featured">
          <div className="metric-copy">
            <span>{t('overview.currentCost')}</span>
            <strong data-status={fullyUnpriced}>{currentCost}</strong>
            <small>
              {t('overview.pricingCoverage')}{' '}
              {formatPercent(coverage, locale, Number.isInteger(coverage) ? 0 : 1)}
            </small>
            {snapshot.coverage.assumedTokens > 0 ? (
              <small>
                {t('overview.assumedPricingCoverage', {
                  exact: formatPercent(snapshot.coverage.exactPercentage, locale),
                  assumed: formatPercent(snapshot.coverage.assumedPercentage, locale),
                })}
              </small>
            ) : null}
          </div>
          <Coins size={ICON_SIZE_MEDIUM} aria-hidden="true" />
        </article>
        <article className="metric-card metric-card--default">
          <div className="metric-copy">
            <span>{t('overview.periodEndForecast')}</span>
            <strong data-status={!forecastReady}>{forecastValue}</strong>
            <small>{forecastMethod}</small>
          </div>
          <Layers size={ICON_SIZE_MEDIUM} aria-hidden="true" />
        </article>
        <article className="metric-card metric-card--default">
          <div className="metric-copy">
            <span>{t('overview.anomalies')}</span>
            <strong>{formatNumber(snapshot.anomalies.length, locale)}</strong>
            <small>{t('overview.currentPeriod')}</small>
          </div>
          <ArrowUpRight size={ICON_SIZE_MEDIUM} aria-hidden="true" />
        </article>
        <article className="metric-card metric-card--default">
          <div className="metric-copy">
            <span>{t('overview.conservativeSavings')}</span>
            <strong data-status={!pricingCoverageReady}>{savingsValue}</strong>
            <small>{t('overview.overlapAdjusted')}</small>
          </div>
          <PiggyBank size={ICON_SIZE_MEDIUM} aria-hidden="true" />
        </article>
      </section>
      <PricingQualityNotice quality={snapshot.coverage} layout="banner" />

      {!pricingCoverageReady ? (
        <section className="cost-optimization-pricing-gate">
          <strong>{t('overview.pricingGateTitle')}</strong>
          <span>
            {t('overview.pricingGateDescription', {
              current: formatNumber(coverage, locale),
              required: formatNumber(snapshot.settings.minimumPricingCoveragePercentage, locale),
            })}
          </span>
        </section>
      ) : null}

      <CostForecastSummary forecast={forecast} />

      <div className="cost-optimization-summary-grid">
        <section className="panel">
          <h2>{t('overview.topRecommendations')}</h2>
          {recommendations.length > 0 ? (
            <ul className="cost-optimization-summary-list">
              {recommendations.map((recommendation) => {
                const Icon = RECOMMENDATION_ICONS[recommendation.type];
                return (
                  <li key={recommendation.id}>
                    <Icon size={ICON_SIZE_LARGE} aria-hidden="true" />
                    <div>
                      <strong>{t(`recommendation.${recommendation.type}`)}</strong>
                      <span>{recommendation.scopeLabel}</span>
                    </div>
                    <em>{formatUsd(recommendation.savingsUsd, locale)}</em>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>{t('overview.noRecommendations')}</p>
          )}
        </section>

        <section className="panel">
          <h2>{t('overview.latestAnomalies')}</h2>
          {anomalies.length > 0 ? (
            <ul className="cost-optimization-summary-list">
              {anomalies.map((anomaly) => {
                const Icon = anomaly.level === 'day' ? CalendarDays : TriangleAlert;
                const date = anomaly.date
                  ? formatDay({ startDate: anomaly.date, endDate: anomaly.date })
                  : undefined;
                return (
                  <li key={anomaly.id}>
                    <Icon size={ICON_SIZE_LARGE} aria-hidden="true" />
                    <div>
                      <strong>{t(`anomaly.level.${anomaly.level}`)}</strong>
                      <span>{anomaly.projectName ?? anomaly.modelId ?? date}</span>
                    </div>
                    <em>{formatUsd(anomaly.actualCostUsd, locale)}</em>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>{t('overview.noAnomalies')}</p>
          )}
        </section>
      </div>
    </div>
  );
};

export default CostOptimizationOverview;
