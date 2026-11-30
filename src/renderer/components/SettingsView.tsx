/**
 * @file 设置视图
 * @description 管理只读用量数据路径的选择、校验反馈、重置和相关警告展示。
 */
import React, { useEffect, useState } from 'react';
import { Check, Folder, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UsageScanResult, UsageWarning } from '../../shared/usageTypes';
import type {
  UsageDataPathIssueCode,
  UsageDataPathSettings,
} from '../../shared/usageDataPathTypes';
import {
  THEME_PREFERENCES,
  type ThemeId,
  type ThemePreference,
  type ThemeSnapshot,
} from '../../shared/theme';
import type { ThemeFeedback } from '../hooks/useTheme';
import { ICON_SIZE_MEDIUM, ICON_SIZE_SMALL } from '../constants/ui';
import { translateUsageWarning } from '../utils/usageWarnings';
import { AppUpdateSettings } from './AppUpdateSettings';
import TokenUnitSelector from './TokenUnitSelector';
import '../styles/settings.css';

interface SettingsViewProps {
  result?: UsageScanResult;
  dataPathSettings: UsageDataPathSettings;
  scanError?: string;
  onSelectDataPath: () => Promise<string | null>;
  onUpdateDataPath: (sessionsDir: string) => Promise<unknown>;
  onResetDataPath: () => Promise<unknown>;
  themeSnapshot: ThemeSnapshot;
  themePending: boolean;
  themeFeedback: ThemeFeedback;
  onThemeChange: (preference: ThemePreference) => Promise<void>;
}

const MAX_VISIBLE_WARNINGS = 8;

const WarningList = ({ warnings }: { warnings: UsageWarning[] }) => {
  const { t } = useTranslation('warnings');
  return (
    <ul className="settings-warnings">
      {warnings.map((warning) => (
        <li key={`${warning.sourceFile}-${warning.line}-${warning.code}`}>
          <TriangleAlert size={ICON_SIZE_SMALL} aria-hidden="true" />
          <span>
            {warning.sourceFile ? `${warning.sourceFile}: ` : ''}
            {translateUsageWarning(warning, t)}
          </span>
        </li>
      ))}
    </ul>
  );
};

const MoreWarnings = ({ warnings }: { warnings: UsageWarning[] }) => {
  const { t } = useTranslation('settings');
  const [open, setOpen] = useState(false);
  return (
    <details
      className="settings-more-warnings"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t('moreWarnings', { count: warnings.length - MAX_VISIBLE_WARNINGS })}</summary>
      {open ? <WarningList warnings={warnings.slice(MAX_VISIBLE_WARNINGS)} /> : null}
    </details>
  );
};

const ThemeWindow = ({ theme }: { theme: ThemeId }) => (
  <span className={`settings-theme-window theme-option--${theme}`}>
    <span className="settings-preview-sidebar">
      <i />
      <i />
      <i />
      <i />
    </span>
    <span className="settings-preview-body">
      <span className="settings-preview-toolbar">
        <i />
        <i />
        <i />
      </span>
      <span className="settings-preview-rows">
        <i />
        <i />
        <i />
      </span>
    </span>
  </span>
);

const DATA_PATH_ISSUE_CODES = new Set<UsageDataPathIssueCode>([
  'path-required',
  'path-not-absolute',
  'path-unreadable',
  'unexpected',
]);

const getUsageDataPathIssueCode = (error: unknown): UsageDataPathIssueCode => {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    DATA_PATH_ISSUE_CODES.has(error.code as UsageDataPathIssueCode)
  ) {
    return error.code as UsageDataPathIssueCode;
  }

  return 'unexpected';
};

const SettingsView: React.FC<SettingsViewProps> = ({
  result,
  dataPathSettings,
  scanError,
  onSelectDataPath,
  onUpdateDataPath,
  onResetDataPath,
  themeSnapshot,
  themePending,
  themeFeedback,
  onThemeChange,
}) => {
  const { t } = useTranslation('settings');
  const [draftPath, setDraftPath] = useState(dataPathSettings.sessionsDir);
  const [pendingAction, setPendingAction] = useState<'select' | 'save' | 'reset' | null>(null);
  const [issueCode, setIssueCode] = useState<UsageDataPathIssueCode | null>(null);
  const [selectionFailed, setSelectionFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const warnings = result?.warnings ?? [];
  const pathChanged = draftPath !== dataPathSettings.sessionsDir;
  const pathDescriptionIds = issueCode
    ? 'usage-data-path-description usage-data-path-default usage-data-path-error'
    : 'usage-data-path-description usage-data-path-default';

  useEffect(() => {
    setDraftPath(dataPathSettings.sessionsDir);
  }, [dataPathSettings.sessionsDir]);

  const runPathAction = async (
    action: 'save' | 'reset',
    operation: () => Promise<unknown>
  ): Promise<void> => {
    setPendingAction(action);
    setIssueCode(null);
    setSelectionFailed(false);
    setSaved(false);

    try {
      await operation();
      setSaved(true);
    } catch (error) {
      setIssueCode(getUsageDataPathIssueCode(error));
    } finally {
      setPendingAction(null);
    }
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void runPathAction('save', () => onUpdateDataPath(draftPath));
  };

  const handleSelect = async (): Promise<void> => {
    setPendingAction('select');
    setIssueCode(null);
    setSelectionFailed(false);
    setSaved(false);

    try {
      const selectedPath = await onSelectDataPath();

      if (selectedPath !== null) {
        setDraftPath(selectedPath);
      }
    } catch {
      setSelectionFailed(true);
    } finally {
      setPendingAction(null);
    }
  };

  const handleReset = (): void => {
    void runPathAction('reset', onResetDataPath);
  };

  const handleThemeChange = (preference: ThemePreference): void => {
    // 保存时保留单选框焦点，权威主题快照返回前不接受下一次切换。
    if (!themePending) {
      void onThemeChange(preference);
    }
  };

  return (
    <section className="aligned-workspace settings-workspace">
      <header className="aligned-heading">
        <h1>{t('title')}</h1>
      </header>
      <article className="panel settings-group" aria-labelledby="settings-appearance-title">
        <div className="settings-appearance-header">
          <div>
            <h2 id="settings-appearance-title">{t('appearance.eyebrow')}</h2>
            <p className="settings-description" id="settings-current-theme">
              {t('appearance.current', {
                theme: t(`appearance.options.${themeSnapshot.resolvedTheme}.name`),
              })}
            </p>
          </div>
          <TokenUnitSelector placement="settings" />
        </div>
        <fieldset
          className="theme-selector"
          role="radiogroup"
          aria-label={t('appearance.themeLabel')}
          aria-describedby="settings-current-theme"
          aria-busy={themePending}
          aria-disabled={themePending}
        >
          <legend className="visually-hidden">{t('appearance.themeLabel')}</legend>
          <div className="theme-options">
            {THEME_PREFERENCES.map((preference) => {
              const selected = themeSnapshot.preference === preference;
              const descriptionId = `theme-${preference}-description`;
              return (
                <label key={preference} className="theme-option">
                  <input
                    type="radio"
                    name="theme-preference"
                    value={preference}
                    checked={selected}
                    aria-labelledby={`theme-${preference}-name`}
                    aria-describedby={descriptionId}
                    onChange={() => handleThemeChange(preference)}
                  />
                  <span className="settings-theme-preview" aria-hidden="true">
                    {preference === 'system' ? (
                      <>
                        <ThemeWindow theme="mint-light" />
                        <ThemeWindow theme="emerald-dark" />
                      </>
                    ) : (
                      <ThemeWindow theme={preference} />
                    )}
                  </span>
                  {selected ? <Check className="settings-theme-check" aria-hidden="true" /> : null}
                  <strong id={`theme-${preference}-name`}>
                    {t(`appearance.options.${preference}.name`)}
                  </strong>
                  <span className="visually-hidden" id={descriptionId}>
                    {t(`appearance.options.${preference}.description`)}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
        {themeFeedback === 'saved' ? (
          <p className="settings-theme-success" role="status">
            {t('appearance.saved')}
          </p>
        ) : null}
        {themeFeedback === 'error' ? (
          <p className="form-error" role="alert">
            {t('appearance.saveError')}
          </p>
        ) : null}
      </article>
      <article
        className="panel settings-group settings-directory"
        aria-labelledby="settings-path-title"
      >
        <h2 id="settings-path-title">{t('directoryTitle')}</h2>
        <p id="usage-data-path-description" className="settings-description">
          {t('dataPathDescription')}
        </p>
        <form className="settings-data-path-form" onSubmit={handleSubmit}>
          <div className="settings-path-picker">
            <label className="settings-path-field" htmlFor="usage-data-path">
              <span className="visually-hidden">{t('sessionsDirectory')}</span>
              <Folder size={ICON_SIZE_MEDIUM} aria-hidden="true" />
              <input
                id="usage-data-path"
                value={draftPath}
                title={draftPath}
                readOnly
                disabled={pendingAction !== null}
                aria-describedby={pathDescriptionIds}
                aria-invalid={issueCode !== null}
              />
            </label>
            <button
              className="secondary-button"
              type="button"
              disabled={pendingAction !== null}
              onClick={() => void handleSelect()}
            >
              {pendingAction === 'select' ? t('selectingFolder') : t('selectFolder')}
            </button>
          </div>
          {issueCode ? (
            <p id="usage-data-path-error" className="form-error" role="alert">
              {t(`dataPathValidation.${issueCode}`)}
            </p>
          ) : null}
          {selectionFailed ? (
            <p className="form-error" role="alert">
              {t('selectFolderFailed')}
            </p>
          ) : null}
          <div className="settings-data-path-actions">
            <button
              className="primary-button"
              type="submit"
              disabled={!pathChanged || pendingAction !== null}
            >
              {pendingAction === 'save' ? t('savingPath') : t('savePath')}
            </button>
            <button
              className="secondary-button settings-quiet-action"
              type="button"
              disabled={dataPathSettings.usingDefault || pendingAction !== null}
              aria-describedby="usage-data-path-default"
              onClick={handleReset}
            >
              {pendingAction === 'reset' ? t('restoringDefault') : t('restoreDefault')}
            </button>
            <span
              id="usage-data-path-default"
              className={
                draftPath === dataPathSettings.defaultSessionsDir
                  ? 'visually-hidden'
                  : 'settings-default-path'
              }
            >
              {t('defaultPath', { path: dataPathSettings.defaultSessionsDir })}
            </span>
          </div>
          {saved ? (
            <p className="settings-path-success" role="status">
              {t('pathSaved')}
            </p>
          ) : null}
          {scanError ? (
            <p className="form-error" role="status">
              {t('scanError', { details: scanError })}
            </p>
          ) : null}
        </form>
      </article>
      <AppUpdateSettings />
      <article className="panel settings-group" aria-labelledby="settings-notes-title">
        <h2 id="settings-notes-title">{t('notesTitle')}</h2>
        <dl className="settings-notes">
          <div>
            <dt>{t('scanWarnings', { count: warnings.length })}</dt>
            <dd>
              {warnings.length > 0 ? (
                <WarningList warnings={warnings.slice(0, MAX_VISIBLE_WARNINGS)} />
              ) : (
                t('noWarnings')
              )}
              {warnings.length > MAX_VISIBLE_WARNINGS ? <MoreWarnings warnings={warnings} /> : null}
            </dd>
          </div>
          <div>
            <dt>{t('localReadOnly')}</dt>
            <dd>{t('privacyDescription')}</dd>
          </div>
          <div>
            <dt>{t('costEstimate')}</dt>
            <dd>{t('costDescription')}</dd>
          </div>
        </dl>
      </article>
    </section>
  );
};

export default SettingsView;
