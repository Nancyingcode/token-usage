/**
 * @file 性能指标概览
 * @description
 * 使用现有性能视图模型展示常驻 KPI，不改变缓存、费用、活跃时段或错误率口径。
 */

import React from 'react';
import { Clock3, Coins, Layers, TriangleAlert, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ICON_SIZE_MEDIUM } from '../constants/ui';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { resolveRendererLocale } from '../i18n';
import type { CacheEfficiency } from '../utils/cacheEfficiency';
import type { CostEfficiency } from '../utils/costEfficiency';
import { formatTurnErrorRate, type ErrorRateDetail } from '../utils/errorRateDetail';
import { formatNumber, formatTokenCount, formatPercent, formatUsd } from '../utils/formatters';
import type { HourlyActivity } from '../utils/hourlyActivity';
import AnimatedValue from './AnimatedValue';

interface PerformanceSummaryProps {
  cacheEfficiency: CacheEfficiency;
  costEfficiency: CostEfficiency;
  hourlyActivity: HourlyActivity;
  errorRateDetail: ErrorRateDetail;
}

type SummaryTone = 'warning';

interface PerformanceSummaryCardProps {
  icon: LucideIcon;
  title: string;
  value: string;
  valueTestId: string;
  context: string;
  status?: string;
  tone?: SummaryTone;
}

const EMPTY_METRIC = '—';

const formatHour = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

const formatHourRange = (hour: number): string => `${formatHour(hour)}–${formatHour(hour + 1)}`;

const PerformanceSummaryCard: React.FC<PerformanceSummaryCardProps> = ({
  icon: Icon,
  title,
  value,
  valueTestId,
  context,
  status,
  tone,
}) => (
  <article
    className={`panel performance-summary-card${tone ? ` is-${tone}` : ''}`}
    data-testid="performance-summary-card"
  >
    <div className="performance-metric-heading">
      <h2>{title}</h2>
      <Icon size={ICON_SIZE_MEDIUM} aria-hidden="true" />
    </div>
    <AnimatedValue value={value} className="performance-summary-value" testId={valueTestId} />
    <p>{context}</p>
    {status ? <span className="performance-summary-status">{status}</span> : null}
  </article>
);

const PerformanceSummary: React.FC<PerformanceSummaryProps> = ({
  cacheEfficiency,
  costEfficiency,
  hourlyActivity,
  errorRateDetail,
}) => {
  const { t: tBudgets } = useTranslation('budgets');
  const { t, i18n } = useTranslation('analytics');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const { unit } = useTokenDisplay();
  const cacheRate =
    cacheEfficiency.percentage === null
      ? EMPTY_METRIC
      : formatPercent(cacheEfficiency.percentage, locale);
  const unitCost =
    costEfficiency.unitCostUsdPerMillion === null
      ? EMPTY_METRIC
      : formatUsd(costEfficiency.unitCostUsdPerMillion, locale);
  const peakHour = hourlyActivity.peakHour;
  const errorRate = formatTurnErrorRate(errorRateDetail.errorRate, locale);
  const pricingIncomplete = costEfficiency.coverage.unpricedTokens > 0;
  const assumedPricing = costEfficiency.coverage.assumedTokens > 0;
  const costStatus = pricingIncomplete
    ? t('performance.pricingIncomplete')
    : assumedPricing
      ? t('performance.assumedPricing')
      : undefined;
  const activityStatus = peakHour
    ? undefined
    : hourlyActivity.unallocatedTokens > 0
      ? t('performance.unallocatedActivity', {
          tokens: formatTokenCount(hourlyActivity.unallocatedTokens, locale, unit),
        })
      : t('performance.noActivity');

  return (
    <section className="performance-summary" aria-label={t('performance.summaryLabel')}>
      <PerformanceSummaryCard
        icon={Layers}
        title={t('performance.cacheHitRate')}
        value={cacheRate}
        valueTestId="performance-summary-cache-value"
        context={t('performance.cacheOverviewContext')}
        status={
          cacheEfficiency.hasInconsistentData ? t('performance.cacheInconsistentTitle') : undefined
        }
        tone={cacheEfficiency.hasInconsistentData ? 'warning' : undefined}
      />
      <PerformanceSummaryCard
        icon={Coins}
        title={t('performance.effectiveUnitCost')}
        value={unitCost}
        valueTestId="performance-summary-cost-value"
        context={t('performance.unitCostBasis')}
        status={[
          costStatus,
          costEfficiency.coverage.conditionAssumedTokens
            ? tBudgets('pricing.qualityTitle')
            : undefined,
        ]
          .filter(Boolean)
          .join(' · ')}
        tone={pricingIncomplete ? 'warning' : undefined}
      />
      <PerformanceSummaryCard
        icon={Clock3}
        title={t('performance.peakHours')}
        value={peakHour ? formatHourRange(peakHour.hour) : EMPTY_METRIC}
        valueTestId="performance-summary-activity-value"
        context={
          peakHour
            ? t('performance.peakOverviewContext', {
                share: formatPercent(peakHour.shareOfTotal, locale),
              })
            : t('performance.activityUnavailableContext')
        }
        status={activityStatus}
        tone={hourlyActivity.unallocatedTokens > 0 ? 'warning' : undefined}
      />
      <PerformanceSummaryCard
        icon={TriangleAlert}
        title={t('performance.errorRate')}
        value={errorRate}
        valueTestId="performance-summary-error-value"
        context={
          errorRateDetail.errorRate === null
            ? t('performance.noAssessableTurns')
            : t('performance.errorOverviewContext', {
                count: errorRateDetail.assessedCount,
                failed: formatNumber(errorRateDetail.failedCount, locale),
                assessed: formatNumber(errorRateDetail.assessedCount, locale),
              })
        }
      />
    </section>
  );
};

export default PerformanceSummary;
