import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { ICON_SIZE_SMALL } from '../constants/ui';
import AnimatedValue from './AnimatedValue';

interface MetricCardProps {
  label: string;
  value: string;
  detail?: string;
  extraDetail?: string;
  icon: LucideIcon;
  emphasis: 'featured' | 'default';
}

const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  detail,
  extraDetail,
  icon: Icon,
  emphasis,
}) => {
  const labelId = React.useId();
  return (
    <article className={`metric-card metric-card--${emphasis}`}>
      <div className="metric-copy">
        <p id={labelId}>{label}</p>
        <div className="metric-readout" role="group" aria-labelledby={labelId}>
          <AnimatedValue value={value} animateOnMount={false} />
        </div>
        {detail ? <span>{detail}</span> : null}
        {extraDetail ? <span>{extraDetail}</span> : null}
      </div>
      <div className="metric-icon">
        <Icon size={ICON_SIZE_SMALL} />
      </div>
    </article>
  );
};

export default MetricCard;
