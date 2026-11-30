// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import SettingsView from '../src/renderer/components/SettingsView';
import { TokenDisplayProvider } from '../src/renderer/components/TokenDisplayProvider';
import Toolbar from '../src/renderer/components/Toolbar';
import type { UsageScanResult } from '../src/shared/usageTypes';
import type { ThemeSnapshot } from '../src/shared/theme';
import { createTestI18n } from './helpers/renderWithI18n';

const RESULT: UsageScanResult = {
  sessionsDir: 'C:\\Codex\\sessions',
  scannedAt: '2026-07-24T00:00:00.000Z',
  summary: {
    totals: {
      inputTokens: 0,
      cachedInputTokens: 0,
      outputTokens: 0,
      reasoningOutputTokens: 0,
      totalTokens: 0,
    },
    byDay: [],
    byProject: [],
    sessions: [],
  },
  warnings: [
    {
      sourceFile: 'broken.jsonl',
      code: 'session-file-unreadable',
      details: 'permission denied',
    },
  ],
};
const DATA_PATH_SETTINGS = {
  sessionsDir: 'C:\\Codex\\sessions',
  defaultSessionsDir: 'C:\\Users\\tester\\.codex\\sessions',
  usingDefault: false,
};
const THEME_SNAPSHOT: ThemeSnapshot = {
  preference: 'system',
  resolvedTheme: 'mint-light',
};
const THEME_PROPS = {
  themeSnapshot: THEME_SNAPSHOT,
  themePending: false,
  themeFeedback: null,
  onThemeChange: vi.fn(async () => undefined),
} as const;

describe('SettingsView', () => {
  it.each([
    ['en' as const, 'Local Read-only', 'Unable to read session file: permission denied'],
    ['zh-CN' as const, '本地只读', '无法读取会话文件：permission denied'],
  ])('renders settings and semantic warnings in %s', (locale, heading, warning) => {
    const { container } = render(
      <I18nextProvider i18n={createTestI18n(locale)}>
        <SettingsView
          {...THEME_PROPS}
          result={RESULT}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn()}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
        />
      </I18nextProvider>
    );

    const markup = container.innerHTML;
    expect(markup).toContain(heading);
    expect(container.querySelector('.aligned-heading > h1')?.textContent).toBe(
      locale === 'en' ? 'Settings' : '设置'
    );
    expect(
      [...container.querySelectorAll('.aligned-workspace h2')].map((item) => item.textContent)
    ).toEqual(
      locale === 'en'
        ? ['Appearance', 'Session data directory', 'Version and updates', 'Scan warnings and notes']
        : ['外观', '会话数据目录', '版本与更新', '扫描警告与说明']
    );
    expect(markup).toContain(warning);
    expect(
      container
        .querySelector('[aria-labelledby="settings-appearance-title"] [role="combobox"]')
        ?.getAttribute('aria-label')
    ).toBe(locale === 'en' ? 'Token units, Full numbers' : 'Token 单位，完整数字');
    expect(markup).toContain(locale === 'en' ? 'Preview: 1,234,567' : '预览：1,234,567');
    expect(markup).toContain('broken.jsonl');
    expect(markup).toContain(locale === 'en' ? 'Save path' : '保存路径');
    expect(markup).toContain(locale === 'en' ? 'Choose folder' : '选择文件夹');
    expect(markup).toContain(locale === 'en' ? 'Restore default' : '恢复默认路径');
    expect(markup).toContain('readonly=""');
    expect(markup).toContain(
      'aria-describedby="usage-data-path-description usage-data-path-default"'
    );
  });

  it('saves a directory selected with the native picker and reports validation errors', async () => {
    const selectedPath = 'D:\\Selected\\sessions';
    const onSelectDataPath = vi.fn().mockResolvedValue(selectedPath);
    const onUpdateDataPath = vi.fn().mockRejectedValue({ code: 'path-unreadable' });
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          result={RESULT}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={onSelectDataPath}
          onUpdateDataPath={onUpdateDataPath}
          onResetDataPath={vi.fn()}
        />
      </I18nextProvider>
    );

    expect((screen.getByLabelText('Sessions directory') as HTMLInputElement).readOnly).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    await waitFor(() =>
      expect((screen.getByLabelText('Sessions directory') as HTMLInputElement).value).toBe(
        selectedPath
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save path' }));

    await waitFor(() => expect(onUpdateDataPath).toHaveBeenCalledWith(selectedPath));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Choose an existing, readable directory.'
    );
    expect(screen.getByLabelText('Sessions directory').getAttribute('aria-invalid')).toBe('true');
  });

  it('keeps the current path when the folder picker is canceled', async () => {
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          result={RESULT}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn().mockResolvedValue(null)}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
        />
      </I18nextProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));

    await waitFor(() =>
      expect((screen.getByLabelText('Sessions directory') as HTMLInputElement).value).toBe(
        DATA_PATH_SETTINGS.sessionsDir
      )
    );
    expect((screen.getByRole('button', { name: 'Save path' }) as HTMLButtonElement).disabled).toBe(
      true
    );
  });

  it('asks for an app restart when the folder picker API is unavailable', async () => {
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          result={RESULT}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn().mockRejectedValue(new TypeError('select is not a function'))}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
        />
      </I18nextProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Unable to open the folder picker. Restart the app and try again.'
    );
  });

  it('renders an accessible theme chooser and saves a selected theme', async () => {
    const onThemeChange = vi.fn(async () => undefined);
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn()}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
          onThemeChange={onThemeChange}
        />
      </I18nextProvider>
    );

    expect(screen.getByRole('radiogroup', { name: 'Theme' })).toBeTruthy();
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect((screen.getByRole('radio', { name: /Follow system/ }) as HTMLInputElement).checked).toBe(
      true
    );

    fireEvent.click(screen.getByRole('radio', { name: /Deep Ocean/ }));
    await waitFor(() => expect(onThemeChange).toHaveBeenCalledWith('ocean-dark'));
  });

  it('shares token units across both controls and keeps the selected notation after a language change', async () => {
    const i18n = createTestI18n('en');
    const onRefresh = vi.fn();
    const page = (showSettings: boolean) => (
      <I18nextProvider i18n={i18n}>
        <TokenDisplayProvider>
          <Toolbar
            activeView={showSettings ? 'wrapped' : 'overview'}
            loading={false}
            onRefresh={onRefresh}
            period="month"
            onPeriodChange={vi.fn()}
          />
          {showSettings ? (
            <SettingsView
              {...THEME_PROPS}
              dataPathSettings={DATA_PATH_SETTINGS}
              onSelectDataPath={vi.fn()}
              onUpdateDataPath={vi.fn()}
              onResetDataPath={vi.fn()}
            />
          ) : null}
        </TokenDisplayProvider>
      </I18nextProvider>
    );
    window.localStorage.removeItem('codex-token-usage.token-display-unit');
    const { rerender } = render(page(false));
    const toolbar = screen.getByRole('combobox', { name: 'Token units, Full numbers' });
    toolbar.focus();
    fireEvent.keyDown(toolbar, { key: 'Enter' });
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
      'Full numbers1,234,567',
      'Chinese (万/亿)123.46万',
      'International (K/M/B)1.23M',
    ]);
    fireEvent.keyDown(toolbar, { key: 'ArrowDown' });
    fireEvent.keyDown(toolbar, { key: 'Enter' });
    expect(toolbar.getAttribute('aria-label')).toBe('Token units, Chinese (万/亿)');
    expect(document.activeElement).toBe(toolbar);
    expect(onRefresh).not.toHaveBeenCalled();

    rerender(page(true));
    await act(() => i18n.changeLanguage('zh-CN'));
    expect(screen.getByText('预览：123.46万')).toBeTruthy();
    const settings = screen.getByRole('combobox', { name: 'Token 单位，中文（万/亿）' });
    fireEvent.click(settings);
    fireEvent.click(screen.getByRole('option', { name: /国际（K\/M\/B）/ }));
    expect(document.activeElement).toBe(settings);
    expect(screen.getByText('预览：1.23M')).toBeTruthy();

    rerender(page(false));
    const selected = screen.getByRole('combobox', { name: 'Token 单位，国际（K/M/B）' });
    expect(selected.textContent).toContain('K/M/B');
    selected.focus();
    fireEvent.keyDown(selected, { key: 'Enter' });
    fireEvent.keyDown(selected, { key: 'Home' });
    fireEvent.keyDown(selected, { key: 'Escape' });
    expect(selected.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(selected);
    expect(selected.getAttribute('aria-label')).toBe('Token 单位，国际（K/M/B）');
    window.localStorage.removeItem('codex-token-usage.token-display-unit');
  });

  it.each([
    ['system', 'emerald-dark', 'Emerald Night', 'Follow system'],
    ['sand-light', 'sand-light', 'Warm Sand', 'Warm Sand'],
  ] as const)(
    'identifies the resolved theme and selected preview for %s',
    (preference, resolvedTheme, name, option) => {
      render(
        <I18nextProvider i18n={createTestI18n('en')}>
          <SettingsView
            {...THEME_PROPS}
            themeSnapshot={{ preference, resolvedTheme }}
            dataPathSettings={DATA_PATH_SETTINGS}
            onSelectDataPath={vi.fn()}
            onUpdateDataPath={vi.fn()}
            onResetDataPath={vi.fn()}
          />
        </I18nextProvider>
      );
      expect(screen.getByText(`Current theme: ${name}`)).toBeTruthy();
      expect(screen.getByRole('radio', { name: option, checked: true })).toBeTruthy();
    }
  );

  it('announces a successful reset beside the directory controls', async () => {
    const reset = vi.fn().mockResolvedValue(undefined);
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn()}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={reset}
        />
      </I18nextProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Restore default' }));
    expect((await screen.findByText('Data path saved.')).getAttribute('role')).toBe('status');
    expect(reset).toHaveBeenCalledOnce();
  });

  it('keeps keyboard focus available while saving and ignores another theme choice', () => {
    const onThemeChange = vi.fn();
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          themePending
          onThemeChange={onThemeChange}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn()}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
        />
      </I18nextProvider>
    );
    const current = screen.getByRole('radio', { name: 'Follow system' });
    current.focus();
    expect(document.activeElement).toBe(current);
    expect(screen.getByRole('radiogroup', { name: 'Theme' }).getAttribute('aria-busy')).toBe(
      'true'
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Deep Ocean' }));
    expect(onThemeChange).not.toHaveBeenCalled();
    expect((current as HTMLInputElement).checked).toBe(true);
  });

  it('keeps further parser warnings available after the compact list', async () => {
    const warnings = Array.from({ length: 10 }, (_, index) => ({
      ...RESULT.warnings[0],
      sourceFile: `session-${index + 1}.jsonl`,
    }));
    render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          result={{ ...RESULT, warnings }}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn()}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
        />
      </I18nextProvider>
    );
    expect(screen.getByText('10 scan warnings')).toBeTruthy();
    const summary = screen.getByText('2 more warnings');
    const details = summary.closest('details');
    expect(details?.open).toBe(false);
    fireEvent.click(summary);
    expect(details?.open).toBe(true);
    await waitFor(() => expect(details?.textContent).toContain('session-10.jsonl'));
  });

  it('announces saved and failed theme changes without relying on color', () => {
    const { rerender } = render(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn()}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
          themeFeedback="saved"
        />
      </I18nextProvider>
    );

    expect(screen.getByText('Theme saved.').getAttribute('role')).toBe('status');

    rerender(
      <I18nextProvider i18n={createTestI18n('en')}>
        <SettingsView
          {...THEME_PROPS}
          dataPathSettings={DATA_PATH_SETTINGS}
          onSelectDataPath={vi.fn()}
          onUpdateDataPath={vi.fn()}
          onResetDataPath={vi.fn()}
          themeFeedback="error"
        />
      </I18nextProvider>
    );

    expect(screen.getByRole('alert').textContent).toContain('Unable to save the theme');
  });
});
