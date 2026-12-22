import { useEffect } from 'react';
import { config } from '../config';

export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${config.appName}` : config.appName;
  }, [title]);
}
