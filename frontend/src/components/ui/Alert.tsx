import type { ReactNode, Ref } from 'react';
import { Icon, type IconName } from '../Icon';

type AlertTone = 'error' | 'success' | 'info' | 'warning';

const TONES: Record<AlertTone, { box: string; icon: IconName; iconColor: string }> = {
  error: { box: 'border-danger/35 bg-danger-soft', icon: 'alert', iconColor: 'text-danger' },
  success: { box: 'border-success/35 bg-success-soft', icon: 'check', iconColor: 'text-success' },
  info: { box: 'border-line-strong/40 bg-sunken', icon: 'info', iconColor: 'text-muted' },
  warning: { box: 'border-warning/35 bg-warning-soft', icon: 'alert', iconColor: 'text-warning' },
};

interface AlertProps {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
  /**
   * Errors are announced (role="alert"); the others are polite (role="status").
   * Pass `live={false}` when focus is moved to the message instead.
   */
  live?: boolean;
  /** Ref + tabIndex=-1 on the message itself, so callers can move focus to it. */
  messageRef?: Ref<HTMLParagraphElement>;
}

export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className = '',
  live = true,
  messageRef,
}: AlertProps) {
  const style = TONES[tone];
  const role = live ? (tone === 'error' ? 'alert' : 'status') : undefined;
  return (
    <div
      role={role}
      className={`flex gap-3 rounded-control border p-3.5 text-sm text-ink ${style.box} ${className}`}
    >
      <Icon name={style.icon} className={`mt-0.5 size-5 shrink-0 ${style.iconColor}`} />
      <div className="min-w-0 flex-1 space-y-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? (
          <p
            ref={messageRef}
            tabIndex={messageRef ? -1 : undefined}
            className="leading-relaxed focus:outline-none"
          >
            {children}
          </p>
        ) : null}
        {action ? <div className="pt-1.5">{action}</div> : null}
      </div>
    </div>
  );
}
