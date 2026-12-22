export const GUEST_ORDERS_STORAGE_KEY = 'sushi1010_guest_orders';
export const GUEST_TOKENS_STORAGE_KEY = 'sushi1010_guest_tokens';
export const MAX_GUEST_ORDERS = 20;

export function getStoredGuestOrderIds(): string[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(GUEST_ORDERS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  } catch {
    return [];
  }
}

function getGuestTokensMap(): Record<string, string> {
  if (typeof window === 'undefined') {
    return {};
  }
  try {
    const raw = window.localStorage.getItem(GUEST_TOKENS_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const map: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim().length > 0) {
        map[k] = v;
      }
    }
    return map;
  } catch {
    return {};
  }
}

export function getGuestToken(orderId: string): string | null {
  if (!orderId) {
    return null;
  }
  const tokens = getGuestTokensMap();
  return tokens[orderId] ?? null;
}

export function saveGuestOrderToken(orderId: string, guestToken?: string | null): void {
  if (typeof window === 'undefined' || !orderId) {
    return;
  }
  try {
    const cleanId = orderId.trim();
    if (!cleanId) {
      return;
    }
    const existingIds = getStoredGuestOrderIds().filter((id) => id !== cleanId);
    const updatedIds = [cleanId, ...existingIds].slice(0, MAX_GUEST_ORDERS);
    window.localStorage.setItem(GUEST_ORDERS_STORAGE_KEY, JSON.stringify(updatedIds));

    if (guestToken && guestToken.trim().length > 0) {
      const tokens = getGuestTokensMap();
      tokens[cleanId] = guestToken.trim();
      window.localStorage.setItem(GUEST_TOKENS_STORAGE_KEY, JSON.stringify(tokens));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getGuestOrderIdsParam(): string {
  const ids = getStoredGuestOrderIds();
  if (ids.length === 0) {
    return '';
  }
  const tokens = getGuestTokensMap();
  return ids
    .map((id) => {
      const token = tokens[id];
      return token ? `${id}:${token}` : id;
    })
    .join(',');
}
