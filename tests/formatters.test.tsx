import { describe, expect, it, vi } from 'vitest';
import type { SupportedLocale } from '../src/shared/i18n/locale';
import {
  createCalendarDateRangeFormatter,
  formatCompactNumber,
  formatNumber,
  formatPercent,
  formatShortDateTime,
  formatTokenCount,
  formatUsd,
} from '../src/renderer/utils/formatters';

describe('renderer formatters', () => {
  it.each([
    [0, '0', '0', '0'],
    [850, '850', '850', '850'],
    [999, '999', '999', '999'],
    [1_000, '1,000', '1,000', '1K'],
    [9_999, '9,999', '9,999', '10K'],
    [10_000, '10,000', '1万', '10K'],
    [12_345, '12,345', '1.23万', '12.35K'],
    [-999.5, '-999.5', '-999.5', '-999.5'],
    [-12_345, '-12,345', '-1.23万', '-12.35K'],
    [999_994, '999,994', '100万', '999.99K'],
    [999_995, '999,995', '100万', '1M'],
    [1_234_567, '1,234,567', '123.46万', '1.23M'],
    [99_999_949, '99,999,949', '9,999.99万', '100M'],
    [99_999_950, '99,999,950', '1亿', '100M'],
    [1_234_567_890, '1,234,567,890', '12.35亿', '1.23B'],
    [9_000_000_000_499_999, '9,000,000,000,499,999', '90,000,000亿', '9,000,000B'],
    [9_000_000_000_500_000, '9,000,000,000,500,000', '90,000,000.01亿', '9,000,000B'],
    [9_000_000_004_999_999, '9,000,000,004,999,999', '90,000,000.05亿', '9,000,000B'],
    [Number.MAX_SAFE_INTEGER, '9,007,199,254,740,991', '90,071,992.55亿', '9,007,199.25B'],
  ] as const)(
    'formats %s independently of the UI language',
    (value, full, chinese, international) => {
      for (const locale of ['en', 'zh-CN'] as const) {
        expect(formatTokenCount(value, locale, 'full')).toBe(full);
        expect(formatTokenCount(value, locale, 'chinese')).toBe(chinese);
        expect(formatTokenCount(value, locale, 'international')).toBe(international);
      }
    }
  );

  it('reuses overview number formats for new values and when switching languages', () => {
    const formatOverviewValues = (locale: SupportedLocale, value: number): string[] => [
      formatNumber(value, locale),
      formatCompactNumber(value / 100, locale),
      formatCompactNumber(value, locale),
      formatUsd(value / 1_000, locale),
    ];
    expect(formatOverviewValues('en', 12_345)).toEqual(['12,345', '123', '12.3K', '$12.345']);
    expect(formatOverviewValues('zh-CN', 12_345)).toEqual(['12,345', '123', '1.2万', 'US$12.345']);

    const NumberFormatter = Intl.NumberFormat;
    const formats = vi.spyOn(Intl, 'NumberFormat').mockImplementation(function (locales, options) {
      return new NumberFormatter(locales, options);
    });
    try {
      expect(formatOverviewValues('en', 23_456)).toEqual(['23,456', '235', '23.5K', '$23.456']);
      expect(formatOverviewValues('zh-CN', 23_456)).toEqual([
        '23,456',
        '235',
        '2.3万',
        'US$23.456',
      ]);
      expect(formats).not.toHaveBeenCalled();
    } finally {
      formats.mockRestore();
    }
  });

  it('formats regular and compact token values', () => {
    expect(formatNumber(1_234, 'en')).toBe('1,234');
    expect(formatCompactNumber(1_200, 'en')).toBe('1.2K');
    expect(formatCompactNumber(12_000, 'zh-CN')).toBe('1.2万');
  });

  it('returns a stable fallback for invalid dates', () => {
    expect(formatShortDateTime('not-a-date', 'en', 'Unknown date')).toBe('Unknown date');
    expect(formatShortDateTime('not-a-date', 'zh-CN', '未知日期')).toBe('未知日期');
  });

  it('formats the complete endpoints of calendar ranges and labels a single day once', () => {
    const range = { startDate: '2025-12-31', endDate: '2026-01-02' };
    expect(createCalendarDateRangeFormatter('en')(range)).toBe(
      'December 31, 2025 – January 2, 2026'
    );
    expect(createCalendarDateRangeFormatter('zh-CN')(range)).toBe('2025年12月31日 – 2026年1月2日');
    expect(
      createCalendarDateRangeFormatter('zh-CN')({
        startDate: '2024-02-29',
        endDate: '2024-02-29',
      })
    ).toBe('2024年2月29日');
  });

  it('omits the year for compact calendar ranges within one year', () => {
    const week = { startDate: '2026-11-22', endDate: '2026-11-28' };
    expect(createCalendarDateRangeFormatter('en', 'compact')(week)).toBe('Nov 22 – Nov 28');
    expect(createCalendarDateRangeFormatter('zh-CN', 'compact')(week)).toBe('11月22日 – 11月28日');
    expect(
      createCalendarDateRangeFormatter(
        'en',
        'compact'
      )({
        startDate: '2025-12-31',
        endDate: '2026-01-01',
      })
    ).toBe('December 31, 2025 – January 1, 2026');
  });

  it('formats budget costs and actual percentages', () => {
    expect(formatUsd(12.3456, 'en')).toBe('$12.3456');
    expect(formatUsd(12.3456, 'zh-CN')).toBe('US$12.3456');
    expect(formatPercent(111.6, 'en')).toBe('112%');
  });
});
