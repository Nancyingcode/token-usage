/**
 * @file 会话用量行
 * @description 在可比较的摘要行后展示独立详情，保留诊断入口与键盘阅读位置。
 */
import { type KeyboardEvent, useId, useRef, useState } from 'react';
import { AlertTriangle, ChevronRight, CircleAlert, CircleCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SessionDiagnosisSeverity } from '../../shared/costOptimizationTypes';
import type { SupportedLocale } from '../../shared/i18n/locale';
import { UNKNOWN_PROJECT_KEY } from '../../shared/usageMath';
import type { UsageSession } from '../../shared/usageTypes';
import { ICON_SIZE_SMALL } from '../constants/ui';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { formatNumber, formatShortDateTime, formatTokenCount } from '../utils/formatters';
import SessionExecutionDetails from './SessionExecutionDetails';
import type { UsageRowDetailField } from './UsageRowDetails';

interface SessionUsageRowProps {
  session: UsageSession;
  maxPageTokens: number;
  locale: SupportedLocale;
  diagnosis?: { cause: string; severity: SessionDiagnosisSeverity; onOpen: () => void };
}

const SHORT_ID_MAX_LENGTH = 12;
const SHORT_ID_PREFIX_LENGTH = 8;
const SHORT_ID_SUFFIX_LENGTH = 4;
const PERCENT_SCALE = 100;

const shortId = (id: string): string =>
  id.length > SHORT_ID_MAX_LENGTH
    ? `${id.slice(0, SHORT_ID_PREFIX_LENGTH)}...${id.slice(-SHORT_ID_SUFFIX_LENGTH)}`
    : id;

const SessionUsageRow = ({ session, maxPageTokens, locale, diagnosis }: SessionUsageRowProps) => {
  const { unit } = useTokenDisplay();
  const { t } = useTranslation('analytics');
  const { t: tCommon } = useTranslation('common');
  const { t: tDiagnosis } = useTranslation('costOptimization');
  const toggleRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const detailsId = `${id}-details`;
  const modelsId = `${id}-models`;
  const [expanded, setExpanded] = useState(false);
  const name = session.threadName || shortId(session.sessionId);
  const effortModels = new Set((session.reasoningEfforts ?? []).map(({ modelId }) => modelId));
  const models = new Set<string | null>();
  for (const { modelId } of session.usageSlices) {
    models.add(modelId?.trim() || null);
  }
  for (const modelId of effortModels) {
    if (modelId !== null) {
      models.add(modelId);
    }
  }
  const modelList = Array.from(models, (id) => id ?? tCommon('value.unknownModel')).join(' · ');
  const projectName =
    session.projectName === UNKNOWN_PROJECT_KEY
      ? t('projects.unknownProject')
      : session.projectName;
  const date = formatShortDateTime(session.startedAt, locale, tCommon('value.unknownDate'));
  const warningCount = session.warnings.length;
  const StatusIcon = warningCount ? AlertTriangle : CircleCheck;
  const DiagnosisIcon = diagnosis?.severity === 'critical' ? CircleAlert : AlertTriangle;
  const totalShare = maxPageTokens > 0 ? (session.totalTokens / maxPageTokens) * PERCENT_SCALE : 0;

  const getDetailFields = (): UsageRowDetailField[] => {
    const fields: UsageRowDetailField[] = [
      {
        label: t('sessions.sessionTitle'),
        value: session.threadName || session.sessionId,
        fullWidth: true,
      },
      { label: t('sessions.input'), value: formatNumber(session.inputTokens, locale) },
      { label: t('sessions.cached'), value: formatNumber(session.cachedInputTokens, locale) },
      { label: t('sessions.output'), value: formatNumber(session.outputTokens, locale) },
      ...(unit === 'full'
        ? []
        : [
            { label: t('sessions.total'), value: formatNumber(session.totalTokens, locale) },
            {
              label: t('sessions.execution.reasoningTokens'),
              value: formatNumber(session.reasoningOutputTokens, locale),
            },
          ]),
      { label: t('sessions.date'), value: date },
      { label: t('sessions.project'), value: projectName },
    ];
    if (session.projectPath) {
      fields.push({ label: t('projects.path'), value: session.projectPath, fullWidth: true });
    }
    const showBasicModelList =
      effortModels.size === 0 || Array.from(models).some((modelId) => !effortModels.has(modelId));
    if (showBasicModelList) {
      fields.push({
        label: t('sessions.execution.models'),
        value: modelList || t('sessions.execution.notRecorded'),
        fullWidth: true,
      });
    }
    return fields;
  };

  const handleDetailKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      setExpanded(false);
      toggleRef.current?.focus();
    }
  };

  return (
    <>
      <div className="session-list-row" data-expanded={expanded} role="row">
        <div
          className="session-row-header"
          role="rowheader"
          aria-colindex={1}
          aria-label={name}
          aria-describedby={modelList ? modelsId : undefined}
          title={session.sessionId}
        >
          <button
            className="session-row-toggle"
            type="button"
            ref={toggleRef}
            aria-label={t('usageRowDetails.label', { name })}
            title={t('usageRowDetails.action')}
            aria-expanded={expanded}
            aria-controls={expanded ? detailsId : undefined}
            onClick={() => setExpanded((open) => !open)}
          >
            <ChevronRight size={ICON_SIZE_SMALL} aria-hidden="true" />
          </button>
          <div className="session-primary-cell">
            <strong title={session.threadName}>{name}</strong>
            {modelList ? (
              <span id={modelsId} className="session-models" title={modelList}>
                {modelList}
              </span>
            ) : null}
            {diagnosis ? (
              <button
                type="button"
                className={`session-diagnosis-badge ${diagnosis.severity}`}
                aria-label={tDiagnosis('diagnostics.sessions.open', { cause: diagnosis.cause })}
                onClick={diagnosis.onOpen}
              >
                <DiagnosisIcon size={ICON_SIZE_SMALL} aria-hidden="true" />
                <span>{diagnosis.cause}</span>
                <ChevronRight size={ICON_SIZE_SMALL} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
        <span
          className="session-secondary-column"
          role="cell"
          aria-colindex={2}
          title={session.projectPath}
        >
          {projectName}
        </span>
        <span className="session-secondary-column session-started-at" role="cell" aria-colindex={3}>
          {date}
        </span>
        <div className="session-list-total" role="cell" aria-colindex={4}>
          <strong>{formatTokenCount(session.totalTokens, locale, unit)}</strong>
          <span className="session-usage-bar" aria-hidden="true">
            <span style={{ inlineSize: `${totalShare}%` }} />
          </span>
        </div>
        <span
          className={
            warningCount ? 'session-parse-status warning-cell' : 'session-parse-status ok-cell'
          }
          role="cell"
          aria-colindex={5}
        >
          <StatusIcon size={ICON_SIZE_SMALL} aria-hidden="true" />
          {warningCount ? tCommon('item.warnings', { count: warningCount }) : tCommon('value.ok')}
        </span>
      </div>
      {expanded ? (
        <div id={detailsId} className="session-detail-row" role="row">
          <div role="cell" aria-colindex={1} aria-colspan={5} onKeyDown={handleDetailKeyDown}>
            <SessionExecutionDetails
              reasoningEfforts={session.reasoningEfforts}
              speedHistory={session.speedHistory}
              speedUsage={session.speedUsage}
              totalTokens={session.totalTokens}
              locale={locale}
              fields={getDetailFields()}
            />
          </div>
        </div>
      ) : null}
    </>
  );
};

export default SessionUsageRow;
