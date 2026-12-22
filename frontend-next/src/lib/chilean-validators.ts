export function normalizeChileanRut(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^0-9K]/g, '')
    .trim();

  if (cleaned.length < 7) {
    return '';
  }

  const body = cleaned.slice(0, -1).replace(/^0+/, '');
  const dv = cleaned.slice(-1);

  if (body.length < 6 || body.length > 9 || !/^\d+$/.test(body) || !/^[0-9K]$/.test(dv)) {
    return '';
  }

  return `${body}-${dv}`;
}

export function isValidChileanRut(raw: string): boolean {
  const normalized = normalizeChileanRut(raw);
  if (!normalized) {
    return false;
  }

  const [body, dv] = normalized.split('-');
  if (!body || !dv) {
    return false;
  }

  let sum = 0;
  let multiplier = 2;

  for (let i = body.length - 1; i >= 0; i -= 1) {
    const digit = Number.parseInt(body[i] || '0', 10);
    sum += digit * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }

  const remainder = 11 - (sum % 11);
  const expectedDv = remainder === 11 ? '0' : remainder === 10 ? 'K' : String(remainder);
  return dv === expectedDv;
}

export function formatChileanRutDisplay(raw: string): string {
  const normalized = normalizeChileanRut(raw);
  if (!normalized) {
    return raw.trim();
  }
  const [body, dv] = normalized.split('-');
  if (!body || !dv) {
    return raw.trim();
  }
  const formattedBody = body.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${formattedBody}-${dv}`;
}

function extractRawChileanLocalDigits(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('56') && digits.length >= 10) {
    digits = digits.slice(2);
  }
  return digits;
}

export function extractChileanLocalPhone(raw: string): string {
  return extractRawChileanLocalDigits(raw).slice(0, 9);
}

export function formatChileanFullPhone(raw: string): string {
  const local = extractChileanLocalPhone(raw);
  return local ? `+56${local}` : '';
}

export function isValidChileanLocalPhone(raw: string): boolean {
  const rawLocal = extractRawChileanLocalDigits(raw);
  return /^[1-9]\d{7,8}$/.test(rawLocal);
}

export function isValidChileanMobilePhone(raw: string): boolean {
  const rawLocal = extractRawChileanLocalDigits(raw);
  return /^9\d{8}$/.test(rawLocal);
}
