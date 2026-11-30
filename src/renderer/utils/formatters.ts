/**
 * @file 界面数值和日期格式化
 * @description 在当前语言下格式化读数并保留 Token 显示偏好的独立单位体系。
 */
import { parseCalendarDate } from '../../shared/calendarDate';
import type { SupportedLocale } from '../../shared/i18n/locale';
import type { UsageDateRange } from '../../shared/usageTypes';
import type { TokenDisplayUnit } from './tokenDisplayPreference';

const COMPACT_NUMBER_THRESHOLD = 1_000;
const PERCENT_BASE = 100;
const USD_MINIMUM_FRACTION_DIGITS = 2;
const USD_MAXIMUM_FRACTION_DIGITS = 4;

const createLocalizedNumberFormatter = (options?: Intl.NumberFormatOptions) => {
  // 每种固定格式仅为已使用的界面语言创建实例，随渲染进程释放；数值变化无需重新初始化 ICU。
  const formatters = new Map<SupportedLocale, Intl.NumberFormat>();
  return (value: number, locale: SupportedLocale = 'en'): string => {
    let formatter = formatters.get(locale);
    if (!formatter) {
      formatter = new Intl.NumberFormat(locale, options);
      formatters.set(locale, formatter);
    }
    return formatter.format(value);
  };
};

const formatCompactInteger = createLocalizedNumberFormatter({
  notation: 'compact',
  maximumFractionDigits: 0,
});
const formatCompactDecimal = createLocalizedNumberFormatter({
  notation: 'compact',
  maximumFractionDigits: 1,
});

export const formatCompactNumber = (value: number, locale: SupportedLocale = 'en'): string =>
  value >= COMPACT_NUMBER_THRESHOLD
    ? formatCompactDecimal(value, locale)
    : formatCompactInteger(value, locale);

export const formatNumber = createLocalizedNumberFormatter();

const TOKEN_FRACTION_DIGITS = 2;
const DECIMAL_RADIX = 10;
const TOKEN_FRACTION_SCALE = DECIMAL_RADIX ** TOKEN_FRACTION_DIGITS;
const formatScaledTokenNumber = createLocalizedNumberFormatter({
  maximumFractionDigits: TOKEN_FRACTION_DIGITS,
});

interface TokenScale {
  divisor: number;
  suffix: string;
}

const TOKEN_SCALES = {
  chinese: [
    { divisor: 10_000, suffix: '万' },
    { divisor: 100_000_000, suffix: '亿' },
  ],
  international: [
    { divisor: 1_000, suffix: 'K' },
    { divisor: 1_000_000, suffix: 'M' },
    { divisor: 1_000_000_000, suffix: 'B' },
  ],
} satisfies Record<Exclude<TokenDisplayUnit, 'full'>, TokenScale[]>;

export const formatTokenCount = (
  value: number,
  locale: SupportedLocale,
  unit: TokenDisplayUnit
): string => {
  if (unit === 'full') return formatNumber(value, locale);

  const magnitude = Math.abs(value);
  let scale: TokenScale | undefined;
  for (const next of TOKEN_SCALES[unit]) {
    // 首档按原值进入；已经缩写的值按显示精度进位，例如 999.995K 应直接读作 1M。
    const roundingAllowance = scale ? scale.divisor / TOKEN_FRACTION_SCALE / 2 : 0;
    if (magnitude < next.divisor - roundingAllowance) break;
    scale = next;
  }
  if (!scale) return formatNumber(value, locale);

  // 先用原始 Token 的余数判定进位，避免极大整数在缩放时丢失刚好低于半步的差额。
  const step = scale.divisor / TOKEN_FRACTION_SCALE;
  const remainder = magnitude % step;
  const wholeSteps = (magnitude - remainder) / step;
  const roundedSteps = remainder >= step / 2 ? wholeSteps + 1 : wholeSteps;
  const scaledValue = (Math.sign(value) * roundedSteps) / TOKEN_FRACTION_SCALE;
  return `${formatScaledTokenNumber(scaledValue, locale)}${scale.suffix}`;
};

export const formatUsd = createLocalizedNumberFormatter({
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: USD_MINIMUM_FRACTION_DIGITS,
  maximumFractionDigits: USD_MAXIMUM_FRACTION_DIGITS,
});

export const formatPercent = (
  value: number,
  locale: SupportedLocale = 'en',
  fractionDigits = 0
): string =>
  new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value / PERCENT_BASE);

export const createCalendarDateRangeFormatter = (
  locale: SupportedLocale,
  style: 'long' | 'compact' = 'long'
): ((range: UsageDateRange) => string) => {
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' });
  const compactFormatter =
    style === 'compact'
      ? new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
      : formatter;

  return ({ startDate, endDate }) => {
    const start = parseCalendarDate(startDate);
    const end = startDate === endDate ? start : parseCalendarDate(endDate);
    const sameYear = start?.getUTCFullYear() === end?.getUTCFullYear();
    const activeFormatter = sameYear ? compactFormatter : formatter;
    const startLabel = start ? activeFormatter.format(start) : startDate;
    const endLabel = end ? activeFormatter.format(end) : endDate;
    return startDate === endDate ? startLabel : `${startLabel} – ${endLabel}`;
  };
};

export const formatShortDateTime = (
  value: string,
  locale: SupportedLocale = 'en',
  fallback = 'Unknown date'
): string => {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return fallback;
  }

  return new Intl.DateTimeFormat(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
};
