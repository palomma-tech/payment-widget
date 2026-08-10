export type PalommaEnvironment = 'production' | 'sandbox';

export type InvoiceStatus = 'ready' | 'paid' | 'cancelled' | 'chargeback';

export type DocumentType =
  | 'cc'
  | 'ce'
  | 'nit'
  | 'ti'
  | 'ps'
  | 'cif'
  | 'ne'
  | 'rc'
  | 'ppt';

export interface CreateInvoiceParams {
  /** Unique invoice reference, e.g. "INV-2026-0001". */
  reference: string;
  /** Amount in COP. Min 3,000 — max 550,000,000. */
  amount: number;
  /** Description shown to the customer. */
  description: string;
  /**
   * URL the customer is redirected to after completing the payment flow.
   * Defaults to the current page URL when omitted.
   */
  redirectUrl?: string;
  customerDocumentNumber: string;
  documentType?: DocumentType;
  customerName?: string;
  contract?: string;
}

export interface Invoice {
  id: string;
  reference: string;
  status: InvoiceStatus;
  amount: number;
  description: string;
  contract: string;
  expirationDate?: string;
  customerDocumentNumber: string;
  customerName?: string;
  createdAt: string;
  /** Palomma hosted payment page. */
  paymentUrl: string;
  // Present only once the invoice is paid (or charged back):
  paymentDate?: string;
  paymentMethod?: string;
  paymentSource?: string;
  paymentAmount?: number;
  settlementDate?: string;
  settlementTime?: string;
  paymentId?: string;
}

export interface PalommaClientOptions {
  apiKey: string;
  environment?: PalommaEnvironment;
}
