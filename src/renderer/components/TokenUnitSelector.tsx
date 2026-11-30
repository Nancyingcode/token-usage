import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTokenDisplay } from '../hooks/useTokenDisplay';
import { resolveRendererLocale } from '../i18n';
import { formatTokenCount } from '../utils/formatters';
import { TOKEN_DISPLAY_UNITS } from '../utils/tokenDisplayPreference';
import SelectMenu from './SelectMenu';

interface TokenUnitSelectorProps {
  placement: 'toolbar' | 'settings';
}

const TOKEN_PREVIEW_COUNT = 1_234_567;

const TokenUnitSelector = ({ placement }: TokenUnitSelectorProps) => {
  const { t, i18n } = useTranslation('common');
  const { unit, setUnit } = useTokenDisplay();
  const locale = resolveRendererLocale(i18n.resolvedLanguage);
  const options = TOKEN_DISPLAY_UNITS.map((value) => ({
    value,
    label: t(`tokenUnits.options.${value}`),
    description: formatTokenCount(TOKEN_PREVIEW_COUNT, locale, value),
  }));
  const label = t('tokenUnits.label');
  const inToolbar = placement === 'toolbar';
  const toolbarLabel = inToolbar ? (
    <>
      <span className="token-unit-prefix">{label} </span>
      {t(`tokenUnits.short.${unit}`)}
    </>
  ) : undefined;
  const menu = (
    <SelectMenu
      className={inToolbar ? 'toolbar-token-units' : undefined}
      value={unit}
      onChange={setUnit}
      options={options}
      triggerLabel={toolbarLabel}
      ariaLabel={t('tokenUnits.selected', { unit: t(`tokenUnits.options.${unit}`) })}
      loadingLabel={t('state.loadingOptions')}
      emptyLabel={t('state.noOptions')}
    />
  );

  if (inToolbar) return menu;

  return (
    <div className="settings-token-units">
      <div>
        <span>{label}</span>
        <p role="status">
          {t('tokenUnits.preview', { value: formatTokenCount(TOKEN_PREVIEW_COUNT, locale, unit) })}
        </p>
      </div>
      {menu}
    </div>
  );
};

export default TokenUnitSelector;
