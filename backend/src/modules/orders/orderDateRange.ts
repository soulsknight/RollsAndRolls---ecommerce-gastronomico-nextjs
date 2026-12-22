const DEFAULT_TIMEZONE = 'America/Santiago';
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface DateWindow {
  from: Date;
  to: Date;
}

function partsInZone(date: Date, timeZone: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const out: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return out;
}

/** Diferencia (ms) entre la hora de pared en `timeZone` y UTC para un instante dado. */
function zoneOffsetMs(date: Date, timeZone: string): number {
  const p = partsInZone(date, timeZone);
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Convierte `YYYY-MM-DD` (día calendario del tenant) al instante UTC de su inicio (00:00:00.000)
 * o fin (23:59:59.999), respetando cambios de horario (DST). Devuelve `null` si el formato es inválido.
 */
export function dateBoundaryToUtc(
  yyyyMmDd: string,
  endOfDay: boolean,
  timeZone: string = DEFAULT_TIMEZONE
): Date | null {
  const m = DATE_RE.exec(String(yyyyMmDd || '').trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;

  const wall = endOfDay ? Date.UTC(y, mo - 1, d, 23, 59, 59, 999) : Date.UTC(y, mo - 1, d, 0, 0, 0, 0);
  // Dos pasadas: la primera estima el offset, la segunda lo corrige si cruzó un cambio de horario.
  let guess = wall - zoneOffsetMs(new Date(wall), timeZone);
  guess = wall - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

/** Día calendario actual (`YYYY-MM-DD`) en la zona horaria del tenant. */
export function todayInZone(now: Date = new Date(), timeZone: string = DEFAULT_TIMEZONE): string {
  const p = partsInZone(now, timeZone);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/**
 * Ventana de fechas del tablero: por defecto HOY (zona del tenant). Si falta un extremo se completa
 * con el otro o con hoy. Se limita a `maxDays` para impedir consultas sin cota.
 */
export function resolveDateWindow(
  params: { dateFrom?: string; dateTo?: string },
  options: { now?: Date; timeZone?: string; maxDays?: number } = {}
): DateWindow {
  const timeZone = options.timeZone || DEFAULT_TIMEZONE;
  const now = options.now ?? new Date();
  const maxDays = options.maxDays ?? 31;
  const today = todayInZone(now, timeZone);

  const fromKey = params.dateFrom || params.dateTo || today;
  const toKey = params.dateTo || params.dateFrom || today;
  const from =
    dateBoundaryToUtc(fromKey, false, timeZone) ?? (dateBoundaryToUtc(today, false, timeZone) as Date);
  let to = dateBoundaryToUtc(toKey, true, timeZone) ?? (dateBoundaryToUtc(today, true, timeZone) as Date);

  if (to.getTime() < from.getTime()) to = dateBoundaryToUtc(fromKey, true, timeZone) ?? to;

  const maxSpanMs = maxDays * 24 * 60 * 60 * 1000;
  const cappedFrom = to.getTime() - from.getTime() > maxSpanMs ? new Date(to.getTime() - maxSpanMs) : from;
  return { from: cappedFrom, to };
}
