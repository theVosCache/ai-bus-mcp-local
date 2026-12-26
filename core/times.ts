// Every time is shown in the zone of the aibus service, as the days of the history are.

const DAY = 86_400_000;
const formats = new Map<string, Intl.DateTimeFormat>();

function format(zone: string | null, name: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${zone ?? ''}|${name}`;
  let found = formats.get(key);
  if (found === undefined) {
    try {
      found = new Intl.DateTimeFormat('en-GB', { ...options, ...(zone === null ? {} : { timeZone: zone }) });
    } catch {
      found = new Intl.DateTimeFormat('en-GB', options); // a zone this computer does not know
    }
    formats.set(key, found);
  }
  return found;
}

const part = (parts: Intl.DateTimeFormatPart[], type: string): string => parts.find((one) => one.type === type)?.value ?? '';

/** The day of a moment, as YYYY-MM-DD. */
export function dayOf(moment: number, zone: string | null): string {
  const parts = format(zone, 'day', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(moment);
  return `${part(parts, 'year')}-${part(parts, 'month')}-${part(parts, 'day')}`;
}

/** Some days before today. Counted on the calendar, because a day can have 23 or 25 hours. */
export function dayBack(now: number, back: number, zone: string | null): string {
  return new Date(Date.parse(`${dayOf(now, zone)}T00:00:00Z`) - back * DAY).toISOString().slice(0, 10);
}

/** `Friday 25 December`, with the year when it is another one. */
export function dayName(day: string, now: number, zone: string | null): string {
  const other = day.slice(0, 4) !== dayOf(now, zone).slice(0, 4);
  return format('UTC', `name${String(other)}`, { weekday: 'long', day: 'numeric', month: 'long', ...(other ? { year: 'numeric' } : {}) }).format(Date.parse(`${day}T00:00:00Z`)).replace(',', '');
}

/** Empty for a time that is none. */
export const clock = (moment: number, zone: string | null): string => (Number.isNaN(moment) ? '' : format(zone, 'clock', { hour: '2-digit', minute: '2-digit' }).format(moment));

export const clockWithSeconds = (moment: number, zone: string | null): string => format(zone, 'seconds', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(moment);

/** As short as it can be: the time today, the weekday in the last week, else the date. */
export function when(time: string, now: number, zone: string | null): string {
  const moment = Date.parse(time);
  if (Number.isNaN(moment)) return '';
  const at = clock(moment, zone);
  const days = Math.round((Date.parse(dayOf(now, zone)) - Date.parse(dayOf(moment, zone))) / DAY);
  if (days === 0) return at;
  if (days > 0 && days < 7) return `${format(zone, 'weekday', { weekday: 'short' }).format(moment)} ${at}`;
  const other = dayOf(moment, zone).slice(0, 4) !== dayOf(now, zone).slice(0, 4);
  return `${format(zone, `date${String(other)}`, { day: 'numeric', month: 'short', ...(other ? { year: 'numeric' } : {}) }).format(moment)} ${at}`;
}

/** How long ago, in the largest whole unit, as the TUI counts it. */
export function age(time: string | null, now: number): string {
  const moment = Date.parse(time ?? '');
  if (Number.isNaN(moment)) return '';
  const minutes = Math.floor(Math.abs(now - moment) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / 1440);
  return days === 1 ? '1 day' : `${days} days`;
}

export const ago = (time: string | null, now: number): string => {
  const text = age(time, now);
  return text === '' || text === 'just now' ? text : `${text} ago`;
};
