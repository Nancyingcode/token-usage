import React from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ICON_SIZE_SMALL } from '../constants/ui';

export interface UsageRowDetailField {
  label: string;
  value: string;
  fullWidth?: boolean;
}

interface UsageRowDetailsProps {
  name: string;
  children: React.ReactNode;
  fields: readonly UsageRowDetailField[];
}

export const UsageRowDetailFields = ({ fields }: Pick<UsageRowDetailsProps, 'fields'>) => (
  <dl className="usage-row-details-fields">
    {fields.map(({ label, value, fullWidth }) => (
      <div key={label} className={fullWidth ? 'usage-row-detail-full-width' : undefined}>
        <dt>{label}</dt>
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

const UsageRowDetails: React.FC<UsageRowDetailsProps> = ({ name, children, fields }) => {
  const { t } = useTranslation('analytics');

  return (
    <details className="usage-row-details">
      <summary aria-label={t('usageRowDetails.label', { name })}>
        <ChevronRight size={ICON_SIZE_SMALL} aria-hidden="true" />
        {children}
      </summary>
      <UsageRowDetailFields fields={fields} />
    </details>
  );
};

export default UsageRowDetails;
