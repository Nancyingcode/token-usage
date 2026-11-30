/**
 * @file 预算总览提醒
 * @description 将阈值提醒与触发策略关联，同屏展示缺少价格的模型和补价操作。
 */
import React from 'react';
import { CircleAlert, Tag, TriangleAlert, X, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type {
  BudgetAlert,
  BudgetPolicyStatus,
  UnpricedModelSummary,
} from '../../shared/budgetTypes';
import { getProjectName } from '../../shared/usageMath';
import { ICON_SIZE_LARGE, ICON_SIZE_SMALL } from '../constants/ui';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { resolveRendererLocale } from '../i18n';
import { formatTokenCount } from '../utils/formatters';

interface BudgetAlertBannerProps {
  alerts: BudgetAlert[];
  statuses: BudgetPolicyStatus[];
  unpricedModels: UnpricedModelSummary[];
  onDismiss: (alertId: string) => void;
  onAddPrice: (modelId: string) => void;
}

interface AlertRowProps {
  icon: LucideIcon;
  tone: 'warning' | 'danger' | 'neutral';
  title: string;
  detail: string;
  action?: React.ReactNode;
}

const AlertRow: React.FC<AlertRowProps> = ({ icon: Icon, tone, title, detail, action }) => (
  <li className="budget-notice">
    <span className={`budget-notice-icon ${tone}`} aria-hidden="true">
      <Icon size={ICON_SIZE_LARGE} />
    </span>
    <div className="budget-notice-copy">
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
    {action}
  </li>
);

const BudgetAlertBanner: React.FC<BudgetAlertBannerProps> = ({
  alerts,
  statuses,
  unpricedModels,
  onDismiss,
  onAddPrice,
}) => {
  const { t, i18n } = useTranslation('budgets');
  const { t: tCommon } = useTranslation('common');
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const { unit } = useTokenDisplay();
  const policies = new Map(statuses.map(({ policy }) => [policy.id, policy]));
  const hasNotices = alerts.length > 0 || unpricedModels.length > 0;
  const headingId = React.useId();

  return (
    <section className="budget-notices" aria-labelledby={headingId}>
      <h2 id={headingId}>{t('alerts.label')}</h2>
      {hasNotices ? (
        <ul>
          {alerts.map((alert) => {
            const policy = policies.get(alert.policyId);
            const projectPath = policy?.scope === 'project' ? policy.projectPath : undefined;
            const scope = projectPath
              ? getProjectName(projectPath)
              : policy && t(`scope.${policy.scope}`);
            const target = policy?.modelTarget;
            let modelName: string | undefined;
            if (target?.kind === 'model') {
              modelName = target.modelId;
            } else if (target?.kind === 'unknown') {
              modelName = t('drawer.unknownModel');
            }
            const period = t('alerts.periodBudget', { period: t(`period.${alert.period}`) });
            const detail = [scope, period, modelName].filter(Boolean).join(' · ');
            const isWarning = alert.severity === 'warning';
            return (
              <AlertRow
                key={alert.id}
                icon={isWarning ? TriangleAlert : CircleAlert}
                tone={isWarning ? 'warning' : 'danger'}
                title={t('alerts.reached', {
                  metric: t(`alerts.metric.${alert.metric}`),
                  thresholdPercent: alert.thresholdPercent,
                })}
                detail={detail}
                action={
                  <button
                    type="button"
                    className="icon-button budget-dismiss"
                    aria-label={t('alerts.dismiss')}
                    title={t('alerts.dismiss')}
                    onClick={() => onDismiss(alert.id)}
                  >
                    <X size={ICON_SIZE_SMALL} aria-hidden="true" />
                  </button>
                }
              />
            );
          })}
          {unpricedModels.map(({ modelId, totalTokens }) => (
            <AlertRow
              key={modelId === undefined ? 'missing-model' : `model-${modelId}`}
              icon={Tag}
              tone="neutral"
              title={t('alerts.unpricedModels')}
              detail={t('alerts.unpricedTokens', {
                model: modelId ?? tCommon('value.unknownModel'),
                tokens: formatTokenCount(totalTokens, locale, unit),
              })}
              action={
                modelId ? (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => onAddPrice(modelId)}
                  >
                    {t('alerts.addPrice')}
                  </button>
                ) : null
              }
            />
          ))}
        </ul>
      ) : (
        <p role="status">{t('alerts.none')}</p>
      )}
    </section>
  );
};

export default BudgetAlertBanner;
