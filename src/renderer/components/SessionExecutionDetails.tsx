/**
 * @file 会话模型、思考强度与线程速度
 * @description 展示按回合归属的用量和线程设置记录，线程设置无法证明某次请求使用的服务档位。
 */
import { useId, useState } from 'react';
import { ChevronRight, History, Layers2, ListTree, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SupportedLocale } from '../../shared/i18n/locale';
import type { ThreadSpeedChange, ThreadSpeedCounts, UsageSession } from '../../shared/usageTypes';
import { ICON_SIZE_MEDIUM, ICON_SIZE_SMALL } from '../constants/ui';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import {
  formatNumber,
  formatPercent,
  formatShortDateTime,
  formatTokenCount,
} from '../utils/formatters';
import { UsageRowDetailFields, type UsageRowDetailField } from './UsageRowDetails';

interface SessionExecutionDetailsProps extends Pick<
  UsageSession,
  'reasoningEfforts' | 'speedHistory' | 'speedUsage' | 'totalTokens'
> {
  locale: SupportedLocale;
  fields: readonly UsageRowDetailField[];
}

const PERCENT_SCALE = 100;
const SHARE_FRACTION_DIGITS = 2;

interface SpeedHistoryProps {
  changes: ThreadSpeedChange[];
  locale: SupportedLocale;
  speedLabel: (tier: string | null) => string;
}

const SpeedHistory = ({ changes, locale, speedLabel }: SpeedHistoryProps) => {
  const { t } = useTranslation('analytics', { keyPrefix: 'sessions.execution' });
  const [open, setOpen] = useState(false);
  // 同一时间可能记录多次切换，旧记录也可能缺少时间，按同一时间的出现顺序标识每次变化。
  const occurrencesByTime = new Map<string | null, number>();
  return (
    <details
      className="session-speed-history"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <History size={ICON_SIZE_SMALL} aria-hidden="true" />
        {t('speedHistory')}
        <ChevronRight
          className="session-disclosure-chevron"
          size={ICON_SIZE_SMALL}
          aria-hidden="true"
        />
      </summary>
      {open ? (
        <ol>
          {changes.map(({ serviceTier, occurredAt }) => {
            const occurrence = (occurrencesByTime.get(occurredAt) ?? 0) + 1;
            occurrencesByTime.set(occurredAt, occurrence);
            return (
              <li key={`${occurredAt ?? ''}/${occurrence}`}>
                <span>{speedLabel(serviceTier)}</span>
                {occurredAt ? (
                  <time dateTime={occurredAt}>
                    {formatShortDateTime(occurredAt, locale, t('timeNotRecorded'))}
                  </time>
                ) : (
                  <span>{t('timeNotRecorded')}</span>
                )}
              </li>
            );
          })}
        </ol>
      ) : null}
    </details>
  );
};

const FastShares = ({
  speedUsage,
  totalTokens,
  locale,
}: Pick<SessionExecutionDetailsProps, 'speedUsage' | 'totalTokens' | 'locale'>) => {
  const { unit } = useTokenDisplay();
  const { t } = useTranslation('analytics', { keyPrefix: 'sessions.execution' });
  const tokens = speedUsage?.tokens;
  const turns = speedUsage?.turns;
  const totalTurns = turns ? turns.standard + turns.fast + turns.ultrafast + turns.unknown : 0;
  const unknownTokens = tokens?.unknown ?? 0;
  const unknownTurns = turns?.unknown ?? 0;

  const describeShare = (
    key: 'fastTokenShareValue' | 'fastTurnShareValue',
    counts: ThreadSpeedCounts | undefined,
    total: number,
    formatCount: (value: number) => string
  ) => {
    if (!counts || total <= counts.unknown) {
      return null;
    }
    const ratio = counts.fast / total;
    return {
      ratio,
      percent: formatPercent(ratio * PERCENT_SCALE, locale, SHARE_FRACTION_DIGITS),
      fraction: t(key, {
        count: total,
        value: formatCount(counts.fast),
        total: formatCount(total),
      }),
    };
  };
  const tokenShare = describeShare('fastTokenShareValue', tokens, totalTokens, (value) =>
    formatTokenCount(value, locale, unit)
  );
  const turnShare = describeShare('fastTurnShareValue', turns, totalTurns, (value) =>
    formatNumber(value, locale)
  );
  const unavailable = t('shareUnavailable');

  return (
    <dl className="session-fast-shares">
      <div className="session-fast-metric session-fast-metric--tokens">
        <dt>{t('fastTokenShare')}</dt>
        <dd>
          <strong className={tokenShare ? 'session-fast-percent' : 'session-fast-unavailable'}>
            {tokenShare?.percent ?? unavailable}
          </strong>
          {tokenShare ? (
            <>
              <span className="session-fast-fraction">{tokenShare.fraction}</span>
              <span
                className="session-fast-ring"
                style={{
                  backgroundImage: `conic-gradient(var(--session-fast-accent) ${Math.min(1, tokenShare.ratio)}turn, var(--session-fast-track) 0)`,
                }}
                aria-hidden="true"
              >
                <span>
                  <Zap size={ICON_SIZE_MEDIUM} aria-hidden="true" />
                </span>
              </span>
            </>
          ) : null}
          {unknownTokens > 0 ? (
            <small className="session-fast-unknown">
              {t('unknownSpeedTokens', {
                count: unknownTokens,
                value: formatTokenCount(unknownTokens, locale, unit),
              })}
            </small>
          ) : null}
        </dd>
      </div>
      <div className="session-fast-metric session-fast-metric--turns">
        <dt>{t('fastTurnShare')}</dt>
        <dd>
          <strong>{turnShare?.percent ?? unavailable}</strong>
          {turnShare ? <span className="session-fast-fraction">{turnShare.fraction}</span> : null}
          {unknownTurns > 0 ? (
            <small className="session-fast-unknown">
              {t('unknownSpeedTurns', {
                count: unknownTurns,
                value: formatNumber(unknownTurns, locale),
              })}
            </small>
          ) : null}
        </dd>
      </div>
    </dl>
  );
};

const SessionExecutionDetails = ({
  reasoningEfforts = [],
  speedHistory = [],
  speedUsage,
  totalTokens,
  locale,
  fields,
}: SessionExecutionDetailsProps) => {
  const { unit } = useTokenDisplay();
  const effortHeadingId = useId();
  const { t: tAnalytics } = useTranslation('analytics');
  const { t } = useTranslation('analytics', { keyPrefix: 'sessions.execution' });
  const { t: tCommon } = useTranslation('common');
  const missing = t('notRecorded');
  const tokenCount = (count: number | null) =>
    count === null ? missing : formatTokenCount(count, locale, unit);
  const speedLabel = (tier: string | null | undefined) => {
    if (tier === 'default') return t('standard');
    if (tier === 'priority' || tier === 'fast') return t('fast');
    if (tier === 'ultrafast') return t('ultrafast');
    return tier || missing;
  };
  const latestSpeed = speedHistory.at(-1)?.serviceTier;
  const hasReasoningEfforts = reasoningEfforts.length > 0;
  const turns = reasoningEfforts.reduce((total, group) => total + group.turnCount, 0);

  return (
    <div className="session-execution-details">
      <div className="session-execution-grid">
        <div className="session-effort-panel">
          <header className="session-effort-heading">
            <h2 id={effortHeadingId}>
              <Layers2 size={ICON_SIZE_MEDIUM} aria-hidden="true" />
              {t('reasoningEffort')}
            </h2>
            <span>
              {hasReasoningEfforts
                ? t('totalTurns', { count: turns, value: formatNumber(turns, locale) })
                : missing}
            </span>
          </header>
          {hasReasoningEfforts ? (
            <table className="session-effort-table" aria-labelledby={effortHeadingId}>
              <thead>
                <tr>
                  <th scope="col">{t('model')}</th>
                  <th scope="col">{t('effort')}</th>
                  <th scope="col">{t('turns')}</th>
                  <th scope="col">{t('totalTokens')}</th>
                  <th scope="col">{t('reasoningTokens')}</th>
                </tr>
              </thead>
              <tbody>
                {reasoningEfforts.map(
                  ({
                    modelId,
                    effort,
                    turnCount,
                    totalTokens: groupTokens,
                    reasoningOutputTokens,
                  }) => (
                    <tr key={JSON.stringify([modelId, effort])}>
                      <th scope="row">{modelId ?? tCommon('value.unknownModel')}</th>
                      <td>
                        <span className="session-effort-badge">{effort ?? t('unknown')}</span>
                      </td>
                      <td>{formatNumber(turnCount, locale)}</td>
                      <td className="session-effort-total">{tokenCount(groupTokens)}</td>
                      <td>{tokenCount(reasoningOutputTokens)}</td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          ) : null}
          <dl className="session-speed-meta">
            <div>
              <dt>{t('latestSpeed')}</dt>
              <dd>{speedLabel(latestSpeed)}</dd>
            </div>
            <div>
              <dt>{t('actualTier')}</dt>
              <dd>{missing}</dd>
            </div>
          </dl>
        </div>
        <FastShares speedUsage={speedUsage} totalTokens={totalTokens} locale={locale} />
      </div>
      <div className="session-detail-disclosures">
        <details className="session-basic-info">
          <summary>
            <ListTree size={ICON_SIZE_SMALL} aria-hidden="true" />
            {tAnalytics('sessions.basicInfo')}
            <ChevronRight
              className="session-disclosure-chevron"
              size={ICON_SIZE_SMALL}
              aria-hidden="true"
            />
          </summary>
          <UsageRowDetailFields fields={fields} />
        </details>
        {speedHistory.length > 1 ? (
          <SpeedHistory changes={speedHistory} locale={locale} speedLabel={speedLabel} />
        ) : null}
      </div>
    </div>
  );
};

export default SessionExecutionDetails;
