/**
 * @file 会话诊断证据时间线
 * @description 在共享时间轴上分轨展示输入、输出、推理、缓存率和模型切换证据。
 */

import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SessionDiagnosisTimelinePoint } from '../../shared/costOptimizationTypes';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { resolveRendererLocale } from '../i18n';
import {
  formatNumber,
  formatPercent,
  formatShortDateTime,
  formatTokenCount,
} from '../utils/formatters';

interface SessionDiagnosisTimelineProps {
  points: SessionDiagnosisTimelinePoint[];
  invalidPointCount: number;
}

const CHART_WIDTH = 720;
const CHART_HEIGHT = 260;
const CHART_PADDING_X = 34;
const CHART_PADDING_Y = 24;
const CHART_INNER_WIDTH = CHART_WIDTH - CHART_PADDING_X * 2;
const CHART_INNER_HEIGHT = CHART_HEIGHT - CHART_PADDING_Y * 2;
// 首尾的数据点靠近图表边缘，顶部居中的读数可同时容纳缩写、完整数量与时间。
const TOKEN_LABEL_CENTER_X = CHART_INNER_WIDTH / 2;
const TOKEN_LANE_SHARE = 0.72;
const POINT_RADIUS = 4;
const PERCENT_BASE = 100;
const TOOLTIP_OFFSET = 10;
const LANE_LABEL_OFFSET = 12;
const MODEL_SWITCH_LABEL_OFFSET = 4;

type TokenSeries = 'input' | 'output' | 'reasoning';

export interface SessionDiagnosisTimelineGeometry {
  points: Array<{
    point: SessionDiagnosisTimelinePoint;
    x: number;
    inputY: number;
    outputY: number;
    reasoningY: number;
    cacheY: number;
  }>;
  tokenLaneHeight: number;
  cacheLaneHeight: number;
}

type TimelineGeometryPoint = SessionDiagnosisTimelineGeometry['points'][number];

const getFiniteTimestamp = (value: string): number => {
  const timestamp = new Date(value).getTime();

  return Number.isFinite(timestamp) ? timestamp : 0;
};

export const buildSessionDiagnosisTimelineGeometry = (
  points: SessionDiagnosisTimelinePoint[],
  width: number,
  height: number
): SessionDiagnosisTimelineGeometry => {
  const safeWidth = Math.max(width, 1);
  const safeHeight = Math.max(height, 1);
  const tokenLaneHeight = safeHeight * TOKEN_LANE_SHARE;
  const cacheLaneHeight = safeHeight - tokenLaneHeight;
  const timestamps = points.map(({ occurredAt }) => getFiniteTimestamp(occurredAt));
  const minTime = timestamps.length > 0 ? Math.min(...timestamps) : 0;
  const maxTime = timestamps.length > 0 ? Math.max(...timestamps) : minTime;
  const timeSpan = Math.max(maxTime - minTime, 1);
  const maxTokens = Math.max(
    1,
    ...points.flatMap(({ inputTokens, outputTokens, reasoningOutputTokens }) => [
      inputTokens,
      outputTokens,
      reasoningOutputTokens,
    ])
  );
  const toTokenY = (tokens: number): number =>
    tokenLaneHeight - (Math.max(tokens, 0) / maxTokens) * tokenLaneHeight;

  return {
    points: points.map((point, index) => {
      const inputTokens = Math.max(point.inputTokens, 0);
      const boundedCached = Math.min(Math.max(point.cachedInputTokens, 0), inputTokens);
      const cacheRate = inputTokens > 0 ? boundedCached / inputTokens : 0;

      return {
        point,
        x: ((timestamps[index] - minTime) / timeSpan) * safeWidth,
        inputY: toTokenY(point.inputTokens),
        outputY: toTokenY(point.outputTokens),
        reasoningY: toTokenY(point.reasoningOutputTokens),
        cacheY: tokenLaneHeight + (1 - cacheRate) * cacheLaneHeight,
      };
    }),
    tokenLaneHeight,
    cacheLaneHeight,
  };
};

const getSeriesTokens = (series: TokenSeries, point: SessionDiagnosisTimelinePoint): number => {
  switch (series) {
    case 'input':
      return point.inputTokens;
    case 'output':
      return point.outputTokens;
    case 'reasoning':
      return point.reasoningOutputTokens;
  }
};

const getSeriesY = (series: TokenSeries, point: TimelineGeometryPoint): number => {
  switch (series) {
    case 'input':
      return point.inputY;
    case 'output':
      return point.outputY;
    case 'reasoning':
      return point.reasoningY;
  }
};

const getPolylinePoints = (
  points: TimelineGeometryPoint[],
  getY: (point: TimelineGeometryPoint) => number
): string => points.map((point) => `${point.x},${getY(point)}`).join(' ');

const getCacheRate = (point: SessionDiagnosisTimelinePoint): number => {
  const inputTokens = Math.max(point.inputTokens, 0);
  const cachedInputTokens = Math.min(Math.max(point.cachedInputTokens, 0), inputTokens);

  return inputTokens > 0 ? cachedInputTokens / inputTokens : 0;
};

const SessionDiagnosisTimeline: React.FC<SessionDiagnosisTimelineProps> = ({
  points,
  invalidPointCount,
}) => {
  const { t, i18n } = useTranslation('costOptimization');
  const { t: tCommon } = useTranslation('common');
  const { unit } = useTokenDisplay();
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const activeId = hoveredId ?? focusedId;
  const geometry = useMemo(
    () => buildSessionDiagnosisTimelineGeometry(points, CHART_INNER_WIDTH, CHART_INNER_HEIGHT),
    [points]
  );
  // 切换指针或焦点只改变可见提示，较长会话的每个数据点无需重复格式化时间和数量。
  const labeledPoints = useMemo(
    () =>
      geometry.points.map((data) => {
        const time = formatShortDateTime(
          data.point.occurredAt,
          locale,
          tCommon('value.unknownDate')
        );
        const tokenLabel = (series: TokenSeries): string => {
          const tokens = getSeriesTokens(series, data.point);
          const value = formatTokenCount(tokens, locale, unit);
          const exact = formatNumber(tokens, locale);
          return t('diagnostics.timeline.tokenPointLabel', {
            series: t(`diagnostics.timeline.series.${series}`),
            value:
              value === exact ? value : t('diagnostics.timeline.tokenPointValue', { value, exact }),
            time,
          });
        };
        return {
          ...data,
          labels: {
            input: tokenLabel('input'),
            output: tokenLabel('output'),
            reasoning: tokenLabel('reasoning'),
            cache: t('diagnostics.timeline.cachePointLabel', {
              value: formatPercent(getCacheRate(data.point) * PERCENT_BASE, locale, 1),
              time,
            }),
          },
        };
      }),
    [geometry.points, locale, t, tCommon, unit]
  );

  const renderPoint = (series: TokenSeries | 'cache', data: (typeof labeledPoints)[number]) => {
    const id = `${series}:${data.point.contributionId}`;
    const cache = series === 'cache';
    const y = cache ? data.cacheY : getSeriesY(series, data);
    const label = data.labels[series];

    return (
      <g key={id} className={`session-diagnosis-timeline-point${cache ? ' cache' : ''}`}>
        <circle
          tabIndex={0}
          role="img"
          aria-label={label}
          cx={data.x}
          cy={y}
          r={POINT_RADIUS}
          onMouseEnter={() => setHoveredId(id)}
          onMouseLeave={() => setHoveredId(null)}
          onFocus={() => setFocusedId(id)}
          onBlur={() => setFocusedId(null)}
        >
          <title>{label}</title>
        </circle>
        {activeId === id ? (
          <text
            className="session-diagnosis-timeline-tooltip"
            role="tooltip"
            x={cache ? data.x : TOKEN_LABEL_CENTER_X}
            y={cache ? Math.max(y - TOOLTIP_OFFSET, TOOLTIP_OFFSET) : -TOOLTIP_OFFSET}
          >
            {label}
          </text>
        ) : null}
      </g>
    );
  };

  return (
    <section className="session-diagnosis-timeline">
      <div className="session-diagnosis-timeline-heading">
        <h3>{t('diagnostics.detail.evidenceTimeline')}</h3>
        <p>{t('diagnostics.timeline.summary')}</p>
      </div>
      <div className="session-diagnosis-timeline-chart">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          role="group"
          aria-label={t('diagnostics.timeline.ariaLabel')}
        >
          <g transform={`translate(${CHART_PADDING_X} ${CHART_PADDING_Y})`}>
            <g data-lane="tokens">
              <text className="session-diagnosis-timeline-lane-label" x="0" y={LANE_LABEL_OFFSET}>
                {t('diagnostics.timeline.tokenLane')}
              </text>
              {(['input', 'output', 'reasoning'] as const).map((series) => (
                <g
                  key={series}
                  className={`session-diagnosis-timeline-series ${series}`}
                  data-series={series}
                >
                  <polyline
                    points={getPolylinePoints(geometry.points, (point) =>
                      getSeriesY(series, point)
                    )}
                  />
                  {labeledPoints.map((point) => renderPoint(series, point))}
                </g>
              ))}
            </g>
            <line
              className="session-diagnosis-timeline-divider"
              x1="0"
              y1={geometry.tokenLaneHeight}
              x2={CHART_INNER_WIDTH}
              y2={geometry.tokenLaneHeight}
            />
            <g data-lane="cache-rate">
              <text
                className="session-diagnosis-timeline-lane-label"
                x="0"
                y={geometry.tokenLaneHeight + LANE_LABEL_OFFSET}
              >
                {t('diagnostics.timeline.cacheLane')}
              </text>
              <polyline
                className="session-diagnosis-timeline-cache-line"
                points={getPolylinePoints(geometry.points, ({ cacheY }) => cacheY)}
              />
              {labeledPoints.map((point) => renderPoint('cache', point))}
            </g>
            {geometry.points.slice(1).map((geometryPoint, index) => {
              const previous = geometry.points[index];
              const from = previous.point.modelId;
              const to = geometryPoint.point.modelId;

              if (!from || !to || from === to) {
                return null;
              }

              const label = t('diagnostics.timeline.modelSwitch', { from, to });

              return (
                <g
                  className="session-diagnosis-timeline-model-switch"
                  key={`model-switch:${geometryPoint.point.contributionId}`}
                  tabIndex={0}
                  role="img"
                  aria-label={label}
                >
                  <line x1={geometryPoint.x} y1="0" x2={geometryPoint.x} y2={CHART_INNER_HEIGHT} />
                  <text x={geometryPoint.x} y={CHART_INNER_HEIGHT - MODEL_SWITCH_LABEL_OFFSET}>
                    {from} → {to}
                  </text>
                  <title>{label}</title>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
      <div className="session-diagnosis-timeline-legend" aria-hidden="true">
        <span className="input">{t('diagnostics.timeline.series.input')}</span>
        <span className="output">{t('diagnostics.timeline.series.output')}</span>
        <span className="reasoning">{t('diagnostics.timeline.series.reasoning')}</span>
        <span className="cache">{t('diagnostics.timeline.cacheLane')}</span>
      </div>
      {invalidPointCount > 0 ? (
        <p className="session-diagnosis-timeline-note">
          {t('diagnostics.detail.invalidTimelinePoints', { count: invalidPointCount })}
        </p>
      ) : null}
    </section>
  );
};

export default SessionDiagnosisTimeline;
