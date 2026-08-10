export interface PendingRecord {
  id: string;
  reference: string;
  paymentUrl: string;
  createdAt: string;
  expirationDate?: string;
}

const KEY_PREFIX = 'palomma-payment:';

/** Fallback expiration for invoices that carry no expirationDate. */
export const MAX_PENDING_MS = 30 * 60 * 1000;

function storageKey(reference: string): string {
  return `${KEY_PREFIX}${reference}`;
}

export function loadPending(reference: string): PendingRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(reference));
    if (!raw) return null;
    const record = JSON.parse(raw) as PendingRecord;
    if (!record.id || !record.paymentUrl || record.reference !== reference) {
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

export function savePending(record: PendingRecord): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(record.reference), JSON.stringify(record));
  } catch {
    // Storage unavailable (private mode, quota): resume simply won't survive reloads.
  }
}

export function clearPending(reference: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(storageKey(reference));
  } catch {
    // Ignore.
  }
}

export function isExpired(record: PendingRecord, now = Date.now()): boolean {
  if (record.expirationDate) {
    const expiresAt = Date.parse(record.expirationDate);
    if (!Number.isNaN(expiresAt)) return now > expiresAt;
  }
  const createdAt = Date.parse(record.createdAt);
  if (!Number.isNaN(createdAt)) return now - createdAt > MAX_PENDING_MS;
  return true;
}
