import React from 'react';
import { CircleAlert, Layers, Tag, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BudgetSnapshotSummary } from '../../shared/budgetTypes';
import { ICON_SIZE_MEDIUM } from '../constants/ui';
import { resolveRendererLocale } from '../i18n';
import { formatNumber } from '../utils/formatters';

interface BudgetSummaryProps {
  summary: BudgetSnapshotSummary;
  policyCount: number;
}

const BudgetSummary: React.FC<BudgetSummaryProps> = ({ summary, policyCount }) => {
  const { t, i18n } = useTranslation('budgets');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const items = [
    { key: 'configured', count: policyCount, icon: Layers, tone: 'neutral' },
    { key: 'approaching', count: summary.warningCount, icon: TriangleAlert, tone: 'warning' },
    { key: 'over', count: summary.overCount, icon: CircleAlert, tone: 'danger' },
    { key: 'unpriced', count: summary.unpricedModelCount, icon: Tag, tone: 'neutral' },
  ] as const;

  return (
    <dl className="budget-metrics" aria-label={t('summary.label')}>
      {items.map(({ key, count, icon: Icon, tone }) => (
        <div key={key} className="summary-card budget-metric">
          <dt>
            {t(`summary.${key}`)}
            <Icon className={tone} size={ICON_SIZE_MEDIUM} aria-hidden="true" />
          </dt>
          <dd>{formatNumber(count, locale)}</dd>
        </div>
      ))}
    </dl>
  );
};

export default BudgetSummary;
