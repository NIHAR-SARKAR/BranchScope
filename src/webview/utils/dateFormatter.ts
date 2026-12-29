import type { DateFormat } from '../../shared/messages';

export function formatDate(dateStr: string, format: DateFormat, now = new Date()): string {
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return dateStr;

  switch (format) {
    case 'iso':
      return `${dateStr.slice(0, 10)} ${dateStr.slice(11, 16)}`;
    case 'short':
      return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    default:
      return formatRelative(date, now);
  }
}

export function formatFullDate(dateStr: string): string {
  const date = new Date(dateStr);
  return isNaN(date.getTime()) ? dateStr : date.toLocaleString();
}

const units: [name: string, seconds: number][] = [
  ['year', 31536000],
  ['month', 2592000],
  ['week', 604800],
  ['day', 86400],
  ['hour', 3600],
  ['minute', 60],
];

function formatRelative(date: Date, now: Date): string {
  const elapsed = Math.floor((now.getTime() - date.getTime()) / 1000);
  for (const [name, seconds] of units) {
    const count = Math.floor(elapsed / seconds);
    if (count >= 1) return `${count} ${name}${count === 1 ? '' : 's'} ago`;
  }
  return 'just now';
}
