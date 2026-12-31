export type Hours = ({ open: string; close: string } | null)[] | null;

/** hours[0] is Sunday. null means no schedule (always open). A close time earlier than opening runs past midnight. */
export function isOpen(hours: Hours, timezone: string, now = new Date()): boolean {
  if (!hours) return true;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const time = `${get('hour')}:${get('minute')}`;
  const today = hours[day];
  const yesterday = hours[(day + 6) % 7];
  if (yesterday && yesterday.close < yesterday.open && time < yesterday.close) return true;
  if (!today) return false;
  return today.close < today.open ? time >= today.open : time >= today.open && time < today.close;
}
