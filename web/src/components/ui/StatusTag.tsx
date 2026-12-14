import {
  AlertTriangle,
  CheckCircle2,
  Lock,
  PlugZap,
  ShieldCheck,
  Snowflake,
  Unlock,
} from 'lucide-react';
import type { StatusLevel } from '../../types/dashboard';
import { statusBadgeVars, statusColorVar } from '../../utils/telemetry';

interface StatusTagProps {
  level: StatusLevel | 'neutral';
  label: string;
  icon?: 'auto' | 'plug' | 'shield' | 'lock' | 'unlock' | 'none';
  variant?: 'boxed' | 'capsule' | 'inline';
}

export function StatusTag({
  level,
  label,
  icon = 'auto',
  variant = 'boxed',
}: StatusTagProps) {
  const badge =
    level === 'neutral'
      ? {
          bg: 'var(--bg-card-recessed)',
          text: 'var(--text-secondary)',
          border: 'var(--border-subtle)',
        }
      : statusBadgeVars(level);
  const inlineColor =
    level === 'neutral' ? 'var(--text-secondary)' : statusColorVar(level);

  const renderIcon = () => {
    if (icon === 'none') return null;
    const cls = 'h-3.5 w-3.5 shrink-0';
    if (icon === 'plug') return <PlugZap className={cls} aria-hidden="true" />;
    if (icon === 'shield') return <ShieldCheck className={cls} aria-hidden="true" />;
    if (icon === 'lock') return <Lock className={cls} aria-hidden="true" />;
    if (icon === 'unlock') return <Unlock className={cls} aria-hidden="true" />;

    if (level === 'neutral') return null;
    if (level === 'cold') return <Snowflake className={cls} aria-hidden="true" />;
    if (level === 'normal') return <CheckCircle2 className={cls} aria-hidden="true" />;
    return <AlertTriangle className={cls} aria-hidden="true" />;
  };

  if (variant === 'inline') {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap"
        style={{ color: inlineColor }}
      >
        {renderIcon()}
        <span>{label}</span>
      </span>
    );
  }

  const shapeClass = variant === 'capsule' ? 'rounded-full px-3' : 'rounded-lg px-2.5';

  return (
    <span
      className={`inline-flex items-center gap-1.5 py-1 text-xs font-semibold whitespace-nowrap ${shapeClass}`}
      style={{
        color: badge.text,
        backgroundColor: badge.bg,
        border: `1px solid ${badge.border}`,
      }}
    >
      {renderIcon()}
      <span>{label}</span>
    </span>
  );
}
