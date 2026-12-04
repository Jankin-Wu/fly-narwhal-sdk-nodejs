/**
 * Local validation and human-readable description of Quartz-dialect cron
 * expressions used by the thumbnail scan scheduler.
 *
 * The rules mirror the expressions the FlyNarwhal client generator emits:
 * six or seven fields (second minute hour day-of-month month day-of-week
 * [year]), with `?`, `L`, `W` and `#` special characters. Validation is pure
 * local computation; use `analysis.previewThumbnailCron` to ask the server
 * for upcoming fire times.
 */

/** Thrown by `parseCronExpression` when an expression is invalid. */
export class CronFormatError extends Error {
  readonly expression?: string;
  readonly field?: number;

  constructor(
    message: string,
    options: { expression?: string; field?: number } = {},
  ) {
    super(message);
    this.name = 'CronFormatError';
    this.expression = options.expression;
    this.field = options.field;
  }
}

/** Which of the six or seven cron fields a field describes, with its bounds. */
export enum CronFieldKind {
  Second = 'second',
  Minute = 'minute',
  Hour = 'hour',
  DayOfMonth = 'day-of-month',
  Month = 'month',
  DayOfWeek = 'day-of-week',
  Year = 'year',
}

const FIELD_BOUNDS: Record<CronFieldKind, { min: number; max: number }> = {
  [CronFieldKind.Second]: { min: 0, max: 59 },
  [CronFieldKind.Minute]: { min: 0, max: 59 },
  [CronFieldKind.Hour]: { min: 0, max: 23 },
  [CronFieldKind.DayOfMonth]: { min: 1, max: 31 },
  [CronFieldKind.Month]: { min: 1, max: 12 },
  [CronFieldKind.DayOfWeek]: { min: 1, max: 7 },
  [CronFieldKind.Year]: { min: 2000, max: 3000 },
};

/** A single validated field of a parsed cron expression. */
export interface CronField {
  kind: CronFieldKind;
  /** Numeric value, only for a plain single-number field. */
  value: number | undefined;
  /** The trimmed field text as it appeared in the expression. */
  source: string;
}

/** A parsed and validated Quartz cron expression. */
export class CronExpression {
  private constructor(
    readonly expression: string,
    readonly fields: readonly CronField[],
  ) {}

  get hasYear(): boolean {
    return this.fields.length === 7;
  }

  get second(): CronField {
    return this.fields[0];
  }
  get minute(): CronField {
    return this.fields[1];
  }
  get hour(): CronField {
    return this.fields[2];
  }
  get dayOfMonth(): CronField {
    return this.fields[3];
  }
  get month(): CronField {
    return this.fields[4];
  }
  get dayOfWeek(): CronField {
    return this.fields[5];
  }
  get year(): CronField | undefined {
    return this.hasYear ? this.fields[6] : undefined;
  }

  /** Parse, throwing `CronFormatError` when invalid. */
  static parse(expression: string): CronExpression {
    const parsed = CronExpression.tryParse(expression);
    if (parsed === null) {
      throw new CronFormatError(lastError ?? 'invalid cron expression', {
        expression: expression.trim(),
      });
    }
    return parsed;
  }

  /** Parse, returning null when invalid. */
  static tryParse(expression: string): CronExpression | null {
    lastError = null;
    const trimmed = expression.trim();
    if (trimmed.length === 0) {
      lastError = 'cron expression is required';
      return null;
    }
    const tokens = trimmed.split(/\s+/);
    if (tokens.length !== 6 && tokens.length !== 7) {
      lastError = `expected 6 or 7 fields, found ${tokens.length}`;
      return null;
    }
    const kinds: CronFieldKind[] = [
      CronFieldKind.Second,
      CronFieldKind.Minute,
      CronFieldKind.Hour,
      CronFieldKind.DayOfMonth,
      CronFieldKind.Month,
      CronFieldKind.DayOfWeek,
      ...(tokens.length === 7 ? [CronFieldKind.Year] : []),
    ];
    const fields: CronField[] = [];
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i];
      const token = tokens[i];
      const field = parseField(kind, token);
      if (field === null) {
        lastError = `invalid ${kind} field "${token}"`;
        return null;
      }
      fields.push(field);
    }
    // Quartz requires exactly one of day-of-month / day-of-week to be `?`.
    const dayUnspecified = fields[3].source === '?';
    const weekUnspecified = fields[5].source === '?';
    if (dayUnspecified === weekUnspecified) {
      lastError = 'exactly one of day-of-month and day-of-week must be "?"';
      return null;
    }
    return new CronExpression(trimmed, Object.freeze(fields));
  }

  /** True when `expression` is a valid Quartz cron expression. */
  static isValid(expression: string): boolean {
    return CronExpression.tryParse(expression) !== null;
  }

  /** Chinese human-readable summary, or null for uncovered shapes. */
  describe(): string | null {
    return describeCronExpression(this.expression);
  }

  toString(): string {
    return this.expression;
  }
}

/** Result of a non-throwing cron validation. */
export interface CronValidation {
  valid: boolean;
  reason?: string;
  description?: string | null;
  expression?: CronExpression;
}

/** Validate an expression without throwing. */
export function checkCronExpression(expression: string): CronValidation {
  const parsed = CronExpression.tryParse(expression);
  if (parsed === null) {
    return { valid: false, reason: lastError ?? 'invalid cron expression' };
  }
  return { valid: true, description: parsed.describe(), expression: parsed };
}

let lastError: string | null = null;

const RANGE = /^(\d+)-(\d+)$/;
const INCREMENT = /^(\d+)\/(\d+)$/;
const STAR_INCREMENT = /^\*\/(\d+)$/;
const LIST = /^\d+(,\d+)*$/;
const NEAREST_WEEKDAY = /^(\d+)W$/;
const NTH_WEEKDAY = /^(\d+)#(\d+)$/;
const LAST_WEEKDAY = /^(\d+)L$/;
const SINGLE = /^\d+$/;

function parseField(kind: CronFieldKind, token: string): CronField | null {
  const { min, max } = FIELD_BOUNDS[kind];
  const inRange = (v: number): boolean => v >= min && v <= max;
  const field = (value?: number): CronField => ({ kind, value, source: token });

  if (SINGLE.test(token)) {
    const value = Number(token);
    return inRange(value) ? field(value) : null;
  }
  if (token === '*') return field();
  if (token === '?') {
    if (
      kind === CronFieldKind.DayOfMonth ||
      kind === CronFieldKind.DayOfWeek ||
      kind === CronFieldKind.Year
    ) {
      return field();
    }
    return null;
  }
  if (token === 'L' && kind === CronFieldKind.DayOfMonth) return field();

  let match: RegExpExecArray | null;
  if ((match = NEAREST_WEEKDAY.exec(token)) !== null) {
    if (kind !== CronFieldKind.DayOfMonth) return null;
    return inRange(Number(match[1])) ? field() : null;
  }
  if ((match = NTH_WEEKDAY.exec(token)) !== null) {
    if (kind !== CronFieldKind.DayOfWeek) return null;
    const weekday = Number(match[1]);
    const nth = Number(match[2]);
    if (!inRange(weekday) || nth < 1 || nth > 5) return null;
    return field();
  }
  if ((match = LAST_WEEKDAY.exec(token)) !== null) {
    if (kind !== CronFieldKind.DayOfWeek) return null;
    return inRange(Number(match[1])) ? field() : null;
  }
  if ((match = RANGE.exec(token)) !== null) {
    const lo = Number(match[1]);
    const hi = Number(match[2]);
    return inRange(lo) && inRange(hi) && lo < hi ? field() : null;
  }
  if ((match = INCREMENT.exec(token)) !== null) {
    const start = Number(match[1]);
    const step = Number(match[2]);
    return inRange(start) && step >= 1 ? field() : null;
  }
  if ((match = STAR_INCREMENT.exec(token)) !== null) {
    return Number(match[1]) >= 1 ? field() : null;
  }
  if (LIST.test(token)) {
    const values = new Set(token.split(',').map(Number));
    if ([...values].some((v) => !inRange(v))) return null;
    return field();
  }
  return null;
}

const WEEKDAY_NAMES = [
  '周日',
  '周一',
  '周二',
  '周三',
  '周四',
  '周五',
  '周六',
];

function expandNumericList(
  token: string,
  min: number,
  max: number,
): number[] | null {
  const values: number[] = [];
  for (const part of token.split(',')) {
    const range = RANGE.exec(part);
    if (range !== null) {
      const lo = Number(range[1]);
      const hi = Number(range[2]);
      if (lo < min || hi > max || lo > hi) return null;
      for (let i = lo; i <= hi; i++) values.push(i);
      continue;
    }
    if (!SINGLE.test(part)) return null;
    const value = Number(part);
    if (value < min || value > max) return null;
    values.push(value);
  }
  return values.sort((a, b) => a - b);
}

/** Chinese human-readable summary, or null for uncovered shapes. */
export function describeCronExpression(expression: string): string | null {
  const parsed = CronExpression.tryParse(expression);
  if (parsed === null) return null;
  const [second, minute, hour, day, month, week] = parsed.expression.split(
    /\s+/,
  );
  if (month !== '*') return null;

  const single = (token: string): number | null =>
    SINGLE.test(token) ? Number(token) : null;

  const stepMinute = INCREMENT.exec(minute);
  const stepHour = INCREMENT.exec(hour);
  const stepSecond = INCREMENT.exec(second);
  if (
    stepSecond !== null &&
    minute === '*' &&
    hour === '*' &&
    day === '*' &&
    week === '?'
  ) {
    return `每 ${stepSecond[2]} 秒`;
  }
  if (stepMinute !== null && hour === '*' && day === '*' && week === '?') {
    return `每 ${stepMinute[2]} 分钟`;
  }
  if (
    stepHour !== null &&
    single(minute) !== null &&
    day === '*' &&
    week === '?'
  ) {
    return `每 ${stepHour[2]} 小时`;
  }

  const m = single(minute);
  const h = single(hour);
  if (second !== '0' || m === null || h === null) return null;
  const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

  if ((day === '*' || day === '?') && (week === '?' || week === '*')) {
    return `每天 ${time}`;
  }
  if (day === '?' && week !== '?' && week !== '*') {
    const days = expandNumericList(week, 1, 7);
    if (days !== null && days.length > 0) {
      return `每周${days.map((d) => WEEKDAY_NAMES[d - 1]).join('、')} ${time}`;
    }
  }
  if (week === '?' && day !== '*' && day !== '?') {
    const days = expandNumericList(day, 1, 31);
    if (days !== null && days.length > 0) {
      return `每月 ${days.join('、')} 号 ${time}`;
    }
  }
  return null;
}
