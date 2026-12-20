// Cron expressions for scheduled generation (build item 5.2, adr/0168): five fields (minute, hour,
// day of month, month, day of week) with `*`, numbers, ranges `a-b`, steps `/n` and lists. A
// schedule runs at most once an hour, so the minute is one number. Times are in an IANA time zone;
// a time that a daylight-saving change skips does not run that day. No regular expressions.

export class CronError extends Error {
  override name = 'CronError';
}

const RANGES: readonly [number, number][] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];
const NAMES = ['minute', 'hour', 'day of month', 'month', 'day of week'];

const isDigits = (text: string) =>
  text.length > 0 && text.length <= 2 && [...text].every((c) => c >= '0' && c <= '9');

function field(text: string, index: number): Set<number> {
  const [lo, hi] = RANGES[index] as [number, number];
  const name = NAMES[index] as string;
  const out = new Set<number>();
  for (const part of text.split(',')) {
    const [range = '', stepText, extra] = part.split('/');
    if (extra !== undefined) throw new CronError(`The ${name} "${part}" is not understood.`);
    const step = stepText === undefined ? 1 : isDigits(stepText) ? Number(stepText) : 0;
    if (step < 1)
      throw new CronError(`The ${name} step in "${part}" is not a whole number above 0.`);
    let from: number;
    let to: number;
    if (range === '*') {
      from = lo;
      to = hi;
    } else {
      const [a = '', b, more] = range.split('-');
      if (more !== undefined || !isDigits(a) || (b !== undefined && !isDigits(b))) {
        throw new CronError(`The ${name} "${part}" is not understood.`);
      }
      from = Number(a);
      to = b === undefined ? (stepText === undefined ? from : hi) : Number(b);
    }
    if (from < lo || to > hi || from > to) {
      throw new CronError(`The ${name} "${part}" is outside ${lo}-${hi}.`);
    }
    for (let v = from; v <= to; v += step) out.add(index === 4 && v === 7 ? 0 : v);
  }
  return out;
}

export interface Cron {
  minute: number;
  hours: Set<number>;
  days: Set<number>;
  months: Set<number>;
  weekdays: Set<number>;
  /** Day of month and day of week both restricted: either may match (as in Vixie cron). */
  either: boolean;
}

export function parseCron(expression: string): Cron {
  const parts = expression.trim().split(' ').filter(Boolean);
  if (parts.length !== 5) {
    throw new CronError(
      'A schedule has five fields: minute, hour, day of month, month and day of week.',
    );
  }
  const minutes = field(parts[0] as string, 0);
  if (minutes.size !== 1)
    throw new CronError('A schedule runs at most once an hour: give one minute.');
  return {
    minute: [...minutes][0] as number,
    hours: field(parts[1] as string, 1),
    days: field(parts[2] as string, 2),
    months: field(parts[3] as string, 3),
    weekdays: field(parts[4] as string, 4),
    either: parts[2] !== '*' && parts[4] !== '*',
  };
}

export function checkTimeZone(zone: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
  } catch {
    throw new CronError(`"${zone}" is not a time zone (use a name such as Europe/Berlin).`);
  }
}

const formats = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function local(at: Date, zone: string) {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      weekday: 'short',
    });
    formats.set(zone, format);
  }
  const parts: Record<string, string> = {};
  for (const p of format.formatToParts(at)) parts[p.type] = p.value;
  return {
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: WEEKDAYS[parts.weekday as string] as number,
  };
}

const MINUTE = 60_000;

/** The first time after `after` that the schedule runs, or null when none within a year. */
export function nextRun(cron: Cron, zone: string, after: Date): Date | null {
  let t = Math.floor(after.getTime() / MINUTE) * MINUTE + MINUTE;
  const end = t + 366 * 24 * 60 * MINUTE;
  while (t <= end) {
    const p = local(new Date(t), zone);
    const dayOk = cron.either
      ? cron.days.has(p.day) || cron.weekdays.has(p.weekday)
      : cron.days.has(p.day) && cron.weekdays.has(p.weekday);
    if (!cron.months.has(p.month) || !dayOk) {
      t += (24 * 60 - (p.hour * 60 + p.minute)) * MINUTE;
    } else if (!cron.hours.has(p.hour)) {
      t += (60 - p.minute) * MINUTE;
    } else if (p.minute !== cron.minute) {
      t += (p.minute < cron.minute ? cron.minute - p.minute : 60 - p.minute) * MINUTE;
    } else {
      return new Date(t);
    }
  }
  return null;
}
