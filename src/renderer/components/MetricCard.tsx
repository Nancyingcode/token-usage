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
}) => (
  <article className={`metric-card metric-card--${emphasis}`}>
    <div className="metric-copy">
      <p>{label}</p>
      <AnimatedValue value={value} />
      {detail ? <span>{detail}</span> : null}
      {extraDetail ? <span>{extraDetail}</span> : null}
    </div>
    <div className="metric-icon">
      <Icon size={ICON_SIZE_SMALL} />
    </div>
  </article>
);

export default MetricCard;
