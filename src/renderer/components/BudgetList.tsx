/**
 * @file 预算状态列表
 * @description
 * 按状态组展示令牌和成本预算进度，并将编辑、删除操作交由上层处理。
 */
import { PricingQualityNotice } from './PricingQualityNotice';
import React from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  BudgetPolicy,
  BudgetPolicyStatus,
  BudgetProgress,
  BudgetSeverity,
} from '../../shared/budgetTypes';
import { ICON_SIZE_SMALL } from '../constants/ui';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { resolveRendererLocale } from '../i18n';
import type { BudgetStatusGroup } from '../utils/budgetViewModel';
import { formatNumber, formatTokenCount, formatPercent, formatUsd } from '../utils/formatters';
import { getStaggeredMotionStyle } from '../utils/motion';

const MAX_PROGRESS_PERCENT = 100;

interface BudgetListProps {
  groups: BudgetStatusGroup[];
  onEdit?: (policy: BudgetPolicy) => void;
  onDelete?: (policy: BudgetPolicy) => void;
}

type CostCellModel =
  | { kind: 'unset' }
  | { kind: 'complete'; progress: BudgetProgress; assumedTokens: number }
  | {
      kind: 'incomplete';
      progress: BudgetProgress;
      unpricedTokens: number;
      assumedTokens: number;
    };

const getCostCellModel = (status: BudgetPolicyStatus): CostCellModel => {
  if (!status.cost) {
    return { kind: 'unset' };
  }

  return status.cost.incomplete
    ? {
        kind: 'incomplete',
        progress: status.cost,
        unpricedTokens: status.unpricedTokens,
        assumedTokens: status.assumedTokens,
      }
    : { kind: 'complete', progress: status.cost, assumedTokens: status.assumedTokens };
};

const getProgressWidth = (percent: number): string =>
  `${Math.min(Math.max(percent, 0), MAX_PROGRESS_PERCENT)}%`;

const getStatusSeverity = (status: BudgetPolicyStatus): BudgetSeverity => {
  const severities = [status.token?.severity, status.cost?.severity];

  if (severities.includes('over')) {
    return 'over';
  }
  if (severities.includes('critical')) {
    return 'critical';
  }
  return severities.includes('warning') ? 'warning' : 'normal';
};

const ProgressBar: React.FC<{ progress: BudgetProgress }> = ({ progress }) => (
  <div className={`progress-track budget-progress ${progress.severity}`}>
    <i style={{ width: getProgressWidth(progress.percent) }} />
  </div>
);

const TokenCell: React.FC<{ progress?: BudgetProgress }> = ({ progress }) => {
  const { t, i18n } = useTranslation('common');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const { unit } = useTokenDisplay();

  if (!progress) {
    return <span className="budget-unset">{t('value.notSet')}</span>;
  }

  const used = formatTokenCount(progress.used, locale, unit);
  const limit = formatTokenCount(progress.limit, locale, unit);
  // 两个舍入结果相同会掩盖刚超限或尚有余量的预算，此时提供原始数量。
  const showExactPair = progress.used !== progress.limit && used === limit;
  const tokenPair = showExactPair
    ? `${formatNumber(progress.used, locale)} / ${formatNumber(progress.limit, locale)}`
    : `${used} / ${limit}`;

  return (
    <div className="budget-progress-cell">
      <div>
        <strong>{formatPercent(progress.percent, locale)}</strong>
        <span>{tokenPair}</span>
      </div>
      <ProgressBar progress={progress} />
    </div>
  );
};

const CostCell: React.FC<{ model: CostCellModel; quality: BudgetPolicyStatus }> = ({
  model,
  quality,
}) => {
  const { t, i18n } = useTranslation('budgets');
  const { t: tCommon } = useTranslation('common');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const { unit } = useTokenDisplay();

  if (model.kind === 'unset') {
    return <span className="budget-unset">{tCommon('value.notSet')}</span>;
  }

  const incomplete = model.kind === 'incomplete';

  return (
    <div className="budget-progress-cell">
      <PricingQualityNotice quality={quality} />
      <div>
        <strong>{formatPercent(model.progress.percent, locale)}</strong>
        <span>
          {formatUsd(model.progress.used, locale)} / {formatUsd(model.progress.limit, locale)}
        </span>
      </div>
      <ProgressBar progress={model.progress} />
      {incomplete ? (
        <small>
          {t('list.pricingIncomplete', {
            tokens: formatTokenCount(model.unpricedTokens, locale, unit),
          })}
        </small>
      ) : null}
      {model.assumedTokens > 0 ? (
        <small>
          {t('list.assumedPricing', {
            tokens: formatTokenCount(model.assumedTokens, locale, unit),
          })}
        </small>
      ) : null}
    </div>
  );
};

const BudgetRow: React.FC<{
  status: BudgetPolicyStatus;
  motionIndex: number;
  onEdit?: BudgetListProps['onEdit'];
  onDelete?: BudgetListProps['onDelete'];
}> = ({ status, motionIndex, onEdit, onDelete }) => {
  const { t } = useTranslation('budgets');
  const costModel = getCostCellModel(status);
  const severity = getStatusSeverity(status);
  const scopeLabel =
    status.policy.scope === 'global' ? t('scope.allProjects') : status.policy.projectPath;
  const modelTarget = status.policy.modelTarget;
  let modelLabel: string;

  if (modelTarget.kind === 'all') {
    modelLabel = t('drawer.allModels');
  } else if (modelTarget.kind === 'unknown') {
    modelLabel = t('drawer.unknownModel');
  } else {
    modelLabel = modelTarget.modelId;
  }
  const editAction = onEdit ? (
    <button
      type="button"
      className="icon-button"
      title={t('list.edit')}
      aria-label={t('list.edit')}
      onClick={() => onEdit(status.policy)}
    >
      <Pencil size={ICON_SIZE_SMALL} />
    </button>
  ) : null;
  const deleteAction = onDelete ? (
    <button
      type="button"
      className="icon-button danger"
      title={t('list.delete')}
      aria-label={t('list.delete')}
      onClick={() => onDelete(status.policy)}
    >
      <Trash2 size={ICON_SIZE_SMALL} />
    </button>
  ) : null;

  return (
    <div className="budget-table-row motion-list-item" style={getStaggeredMotionStyle(motionIndex)}>
      <div className="budget-scope-cell">
        <strong>{scopeLabel}</strong>
        <span>{t(`scope.${status.policy.scope}`)}</span>
      </div>
      <span className="budget-model-cell">{modelLabel}</span>
      <span className="budget-period-cell">{t(`period.${status.policy.period}`)}</span>
      <TokenCell progress={status.token} />
      <CostCell model={costModel} quality={status} />
      <span className={`status-label budget-status budget-status-label ${severity}`}>
        {t(`severity.${severity}`)}
      </span>
      <div className="budget-row-actions">
        {editAction}
        {deleteAction}
      </div>
    </div>
  );
};

const BudgetList: React.FC<BudgetListProps> = ({ groups, onEdit, onDelete }) => {
  const { t } = useTranslation('budgets');
  const motionKey = groups
    .flatMap((group) => group.statuses.map((status) => status.policy.id))
    .join(':');

  if (groups.length === 0) {
    return (
      <section className="budget-empty">
        <h3>{t('list.emptyTitle')}</h3>
        <p>{t('list.emptyDescription')}</p>
      </section>
    );
  }

  return (
    <div key={motionKey} className="budget-groups" data-motion-key={motionKey}>
      {groups.map((group) => (
        <section className="budget-group" key={group.key}>
          <div className="budget-group-heading">
            <h3>{group.key === 'global' ? t('scope.globalBudgets') : t('scope.projectBudgets')}</h3>
            <span>{group.statuses.length}</span>
          </div>
          <div className="budget-table">
            <div className="budget-table-row budget-table-head">
              <span>{t('list.scope')}</span>
              <span>{t('list.model')}</span>
              <span>{t('list.period')}</span>
              <span>{t('list.tokens')}</span>
              <span>{t('list.estimatedCost')}</span>
              <span>{t('list.status')}</span>
              <span>{t('list.actions')}</span>
            </div>
            {group.statuses.map((status, index) => (
              <BudgetRow
                key={status.policy.id}
                status={status}
                motionIndex={index}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
};

export default BudgetList;
