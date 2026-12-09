/**
 * @file 概览趋势的日期分组和 Token 纵轴
 * @description 让不同跨度的区间使用有限数量的数据点，并按最大用量确定刻度。
 */
import {
  formatCalendarDateKey,
  MILLISECONDS_PER_DAY,
  parseCalendarDate,
} from '../../shared/calendarDate';
import type { AccountTokenActivityDay } from '../../shared/accountTokenActivityTypes';
import { addTokenUsage, emptyTokenUsage, getInitialUsageDateRange } from '../../shared/usageMath';
import type { UsageDateRange, UsageDay, UsagePeriod } from '../../shared/usageTypes';
import { shouldUseAccountTokens } from './overviewTokenSource';

const MAX_TREND_POINTS = 31;
const MAX_TREND_TICK_INTERVALS = 3;
const MIN_TREND_TICK_INTERVALS = 2;
const DECIMAL_BASE = 10;
const QUARTER_DECIMAL_MULTIPLIER = 2.5;
const HALF_DECIMAL_MULTIPLIER = 5;
const TREND_TICK_MULTIPLIERS = [1, 2, QUARTER_DECIMAL_MULTIPLIER, HALF_DECIMAL_MULTIPLIER];

export const buildTrendTokenTicks = (maxTokens: number): number[] => {
  const minimumStep = Math.max(1, maxTokens / MAX_TREND_TICK_INTERVALS);
  const magnitude = DECIMAL_BASE ** Math.floor(Math.log10(minimumStep));
  const multiplier =
    TREND_TICK_MULTIPLIERS.find((value) => value * magnitude >= minimumStep) ?? DECIMAL_BASE;
  const step = Math.ceil(multiplier * magnitude);
  const intervals = Math.max(MIN_TREND_TICK_INTERVALS, Math.ceil(maxTokens / step));
  return Array.from({ length: intervals + 1 }, (_, index) => index * step);
};

export interface OverviewTrendDay extends UsageDay {
  endDate?: string;
  accountFallbackTokens?: number;
}

interface TrendBucket extends OverviewTrendDay {
  endDate: string;
}

interface OverviewTrendBuckets {
  buckets: TrendBucket[];
  daysPerPoint: number;
  bucketStartByDay: ReadonlyMap<string, string>;
}

export const buildOverviewTrendBuckets = (
  days: readonly UsageDay[],
  range: UsageDateRange
): OverviewTrendBuckets => {
  const startTime = parseCalendarDate(range.startDate)?.getTime();
  const endTime = parseCalendarDate(range.endDate)?.getTime();
  const bucketStartByDay = new Map<string, string>();
  if (startTime === undefined || endTime === undefined || startTime > endTime) {
    return { buckets: [], daysPerPoint: 1, bucketStartByDay };
  }

  // UTC 午夜只用于计算自然日跨度。范围再长，也只创建图表用到的日期段。
  const dayCount = (endTime - startTime) / MILLISECONDS_PER_DAY + 1;
  const daysPerPoint = Math.ceil(dayCount / MAX_TREND_POINTS);
  const bucketDuration = daysPerPoint * MILLISECONDS_PER_DAY;
  const buckets: TrendBucket[] = Array.from(
    { length: Math.ceil(dayCount / daysPerPoint) },
    (_, index) => {
      const bucketStart = startTime + index * bucketDuration;
      const bucketEnd = Math.min(endTime, bucketStart + bucketDuration - MILLISECONDS_PER_DAY);
      return {
        ...emptyTokenUsage(),
        date: formatCalendarDateKey(new Date(bucketStart)),
        endDate: formatCalendarDateKey(new Date(bucketEnd)),
        sessionCount: 0,
      };
    }
  );

  for (const day of days) {
    const time = parseCalendarDate(day.date)?.getTime();
    if (time === undefined || time < startTime || time > endTime) {
      continue;
    }

    const index = Math.floor((time - startTime) / bucketDuration);
    const bucket = buckets[index];
    buckets[index] = {
      ...bucket,
      ...addTokenUsage(bucket, day),
      sessionCount: bucket.sessionCount + day.sessionCount,
    };
    bucketStartByDay.set(day.date, bucket.date);
  }

  return { buckets, daysPerPoint, bucketStartByDay };
};

export const getAccountTrendRange = (
  period: UsagePeriod,
  localDays: readonly UsageDay[],
  accountDays: readonly AccountTokenActivityDay[],
  anchorDate: string
): UsageDateRange | undefined => {
  if (accountDays.length === 0 || !parseCalendarDate(anchorDate)) return undefined;
  if (period !== 'total') {
    return getInitialUsageDateRange(period, [], new Date(`${anchorDate}T12:00:00`));
  }

  const dates = [...localDays, ...accountDays]
    .map(({ date }) => date)
    .filter((date) => date <= anchorDate && parseCalendarDate(date))
    .sort();
  const startDate = dates[0];
  const endDate = dates.at(-1);
  return startDate && endDate ? { startDate, endDate } : undefined;
};

export const addAccountTrendFallback = (
  buckets: TrendBucket[],
  localDays: readonly UsageDay[],
  accountDays: readonly AccountTokenActivityDay[]
): TrendBucket[] => {
  if (accountDays.length === 0) return buckets;

  const localTokensByDate = new Map(localDays.map(({ date, totalTokens }) => [date, totalTokens]));
  const fallbackByBucket = new Map<string, number>();
  // 必须先按天决定数据来源再按区间相加，避免本地其他日期的用量遮住同组内的账号记录。
  for (const { date, tokens } of accountDays) {
    if (!shouldUseAccountTokens(localTokensByDate.get(date), tokens)) continue;
    const bucket = buckets.find(({ date: start, endDate }) => start <= date && date <= endDate);
    if (!bucket) continue;
    fallbackByBucket.set(bucket.date, (fallbackByBucket.get(bucket.date) ?? 0) + tokens);
  }

  return buckets.map((bucket) => {
    const accountFallbackTokens = fallbackByBucket.get(bucket.date);
    return accountFallbackTokens === undefined ? bucket : { ...bucket, accountFallbackTokens };
  });
};

export const getTrendTokenTotal = ({
  totalTokens,
  accountFallbackTokens,
}: OverviewTrendDay): number => totalTokens + (accountFallbackTokens ?? 0);
