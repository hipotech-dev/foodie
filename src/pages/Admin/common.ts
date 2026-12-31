import { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';

/** Load an admin resource, with optional polling while the tab is visible. */
export function useLoad<T>(path: string, every?: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api<T>(path).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), [path]);
  useEffect(() => {
    load();
    if (!every) return;
    const t = setInterval(() => { if (!document.hidden) load(); }, every);
    return () => clearInterval(t);
  }, [load, every]);
  return { data, error, load };
}
export const dayIn = (tz: string, offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(Date.now() + offset * 86_400_000));
