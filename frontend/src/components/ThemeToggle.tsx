import { setThemePreference, useThemePreference, type ThemePreference } from '../lib/theme';
import { Icon, type IconName } from './Icon';

const NEXT: Record<ThemePreference, ThemePreference> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};
const LABEL: Record<ThemePreference, string> = { system: 'System', light: 'Light', dark: 'Dark' };
const ICON: Record<ThemePreference, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' };

export function ThemeToggle() {
  const preference = useThemePreference();
  return (
    <button
      type="button"
      onClick={() => setThemePreference(NEXT[preference])}
      aria-label={`Theme: ${LABEL[preference]}`}
      title={`Theme: ${LABEL[preference]} (click for ${LABEL[NEXT[preference]]})`}
      className="inline-flex size-11 items-center justify-center rounded-control text-muted transition-colors hover:bg-sunken hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <Icon name={ICON[preference]} />
    </button>
  );
}
