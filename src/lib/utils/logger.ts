/**
 * Structured logger for the tax-strategy pipeline.
 *
 * Output:
 *   06:14:32.123 ▸ upload      pdf_received          name=sample-1040.pdf size=9.1KB
 *   06:14:32.456 ▸ parsing     regex_hit             code=1040.line_11 value=93570
 *   06:14:33.012 ▸ rag         retrieved             query="Maximize Roth IRA" k=6 conf=0.81
 *
 * Levels: info | warn | error | debug (DEBUG=1 enables debug).
 * Scopes: free-form string like 'upload', 'parsing', 'rules', 'rag', 'ai', 'roadmap'.
 */
type Level = 'info' | 'warn' | 'error' | 'debug';

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  blue: '\x1b[34m',
  gray: '\x1b[90m',
} as const;

const SCOPE_COLORS: Record<string, keyof typeof COLORS> = {
  upload: 'cyan',
  parsing: 'magenta',
  rules: 'yellow',
  rag: 'blue',
  ai: 'green',
  roadmap: 'cyan',
  audit: 'gray',
  db: 'gray',
  auth: 'gray',
  notifications: 'gray',
};

const LEVEL_COLORS: Record<Level, keyof typeof COLORS> = {
  info: 'reset',
  warn: 'yellow',
  error: 'red',
  debug: 'gray',
};

const LEVEL_GLYPH: Record<Level, string> = {
  info: '▸',
  warn: '⚠',
  error: '✗',
  debug: '·',
};

function ts(): string {
  const d = new Date();
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

function fmtFields(fields: Record<string, unknown>): string {
  return Object.entries(fields)
    .map(([k, v]) => {
      let s: string;
      if (v === null || v === undefined) s = 'null';
      else if (typeof v === 'string') s = v.includes(' ') ? JSON.stringify(v) : v;
      else if (typeof v === 'number') s = Number.isInteger(v) ? String(v) : v.toFixed(3);
      else if (typeof v === 'boolean') s = String(v);
      else s = JSON.stringify(v);
      if (s.length > 80) s = s.slice(0, 77) + '…';
      return `${COLORS.dim}${k}=${COLORS.reset}${s}`;
    })
    .join(' ');
}

function emit(level: Level, scope: string, event: string, fields: Record<string, unknown>) {
  if (level === 'debug' && process.env.DEBUG !== '1') return;
  const scopeCol = COLORS[SCOPE_COLORS[scope] ?? 'reset'];
  const lvlCol = COLORS[LEVEL_COLORS[level]];
  const glyph = LEVEL_GLYPH[level];
  const line = [
    `${COLORS.dim}${ts()}${COLORS.reset}`,
    `${lvlCol}${glyph}${COLORS.reset}`,
    `${scopeCol}${scope.padEnd(12)}${COLORS.reset}`,
    `${event.padEnd(22)}`,
    fmtFields(fields),
  ].join(' ');
  // Use console.error so logs land on stderr; Next dev pipes them to terminal regardless.
  if (level === 'error') console.error(line);
  else console.log(line);
}

export interface Logger {
  info(event: string, fields?: Record<string, unknown>): void;
  warn(event: string, fields?: Record<string, unknown>): void;
  error(event: string, fields?: Record<string, unknown>): void;
  debug(event: string, fields?: Record<string, unknown>): void;
  /**
   * Start a timer. Calling the returned function logs `event` with `ms` elapsed
   * and any extra fields passed at close time merged with the original ones.
   */
  timer(event: string, fields?: Record<string, unknown>): (extra?: Record<string, unknown>) => void;
}

export function getLogger(scope: string): Logger {
  return {
    info: (e, f = {}) => emit('info', scope, e, f),
    warn: (e, f = {}) => emit('warn', scope, e, f),
    error: (e, f = {}) => emit('error', scope, e, f),
    debug: (e, f = {}) => emit('debug', scope, e, f),
    timer: (event: string, baseFields: Record<string, unknown> = {}) => {
      const start = performance.now();
      return (extra: Record<string, unknown> = {}) =>
        emit('info', scope, event, { ...baseFields, ...extra, ms: Math.round(performance.now() - start) });
    },
  };
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}
