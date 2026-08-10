import type {
  CreateInvoiceParams,
  Invoice,
  PalommaClientOptions,
  PalommaEnvironment,
} from './types';

const BASE_URLS: Record<PalommaEnvironment, string> = {
  production: 'https://api.palomma.com/v1',
  sandbox: 'https://sandbox.api.palomma.com/v1',
};

export class PalommaApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'PalommaApiError';
    this.status = status;
    this.body = body;
  }
}

async function request<T>(
  options: PalommaClientOptions,
  path: string,
  init?: RequestInit,
): Promise<T> {
  const base = BASE_URLS[options.environment ?? 'production'];
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${options.apiKey}`,
      ...init?.headers,
    },
  });

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Non-JSON error bodies are fine; keep body null.
  }

  if (!res.ok) {
    const message =
      (body as { message?: string } | null)?.message ??
      `Palomma API request failed with status ${res.status}`;
    throw new PalommaApiError(message, res.status, body);
  }

  return body as T;
}

export function createInvoice(
  options: PalommaClientOptions,
  params: CreateInvoiceParams,
): Promise<Invoice> {
  return request<Invoice>(options, '/invoices', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function getInvoiceById(
  options: PalommaClientOptions,
  id: string,
): Promise<Invoice> {
  return request<Invoice>(options, `/invoices/${encodeURIComponent(id)}`);
}
