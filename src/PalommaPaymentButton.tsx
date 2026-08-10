import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createInvoice as apiCreateInvoice,
  getInvoiceById as apiGetInvoiceById,
} from './api';
import { openPaymentPopup } from './popup';
import {
  clearPending,
  isExpired,
  loadPending,
  savePending,
  type PendingRecord,
} from './storage';
import type {
  CreateInvoiceParams,
  Invoice,
  InvoiceStatus,
  PalommaEnvironment,
} from './types';

export interface PalommaPaymentButtonProps {
  /**
   * Invoice to create when the button is clicked. Use a stable `reference`
   * for a given payment (e.g. your order id): it is the key used to resume
   * an in-flight payment instead of creating a duplicate invoice.
   */
  invoice: CreateInvoiceParams;

  /**
   * Palomma API key. Only use this directly in the browser for sandbox or
   * internal tools — for production, prefer `createInvoice`/`getInvoice`
   * callbacks that proxy through your backend so the key is never exposed.
   */
  apiKey?: string;
  /** Defaults to 'production'. */
  environment?: PalommaEnvironment;

  /** Backend-proxied invoice creation. Takes precedence over `apiKey`. */
  createInvoice?: (params: CreateInvoiceParams) => Promise<Invoice>;
  /** Backend-proxied invoice lookup, used for status polling. */
  getInvoice?: (id: string) => Promise<Invoice>;

  /** How often to poll the invoice status while a payment is pending. Default 3000 ms. */
  pollIntervalMs?: number;
  /** Show the transaction result below the button when the payment ends. Default true. */
  showResult?: boolean;
  /**
   * Persist the pending invoice in localStorage (keyed by `invoice.reference`)
   * and resume it after reloads instead of creating a duplicate. Default true.
   */
  resume?: boolean;

  /** Payment popup window size. Defaults to 480×760. */
  popupWidth?: number;
  popupHeight?: number;

  onPaymentStart?: (invoice: Invoice) => void;
  /**
   * Fired when the invoice reaches a terminal status (paid, cancelled,
   * chargeback). With `resume` enabled this can also fire shortly after
   * mount, when a payment finished before a reload.
   */
  onPaymentEnd?: (invoice: Invoice) => void;
  onError?: (error: unknown) => void;
  /**
   * Fired when the customer closes the popup while the payment is still
   * pending. The component keeps polling in the background and the button
   * switches to "Continuar pago", reopening the same invoice.
   */
  onDismiss?: () => void;

  /** Button contents. Defaults to "Pagar". */
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
}

type Phase =
  | { name: 'idle' }
  | { name: 'creating' }
  | { name: 'paying'; record: PendingRecord }
  | { name: 'pending'; record: PendingRecord }
  /**
   * The invoice passed its expiration but has not reached a terminal status
   * yet. The payment link is dead, but only the API decides the final state
   * (Palomma cancels expired invoices server-side), so the button stays
   * locked and polling continues until that lands.
   */
  | { name: 'expired'; record: PendingRecord }
  | { name: 'done'; invoice: Invoice }
  | { name: 'error'; error: unknown };

const TERMINAL_STATUSES: InvoiceStatus[] = ['paid', 'cancelled', 'chargeback'];

const POPUP_CLOSE_CHECK_MS = 500;

const defaultButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  padding: '12px 24px',
  border: 'none',
  borderRadius: 8,
  background: '#5b3df5',
  color: '#fff',
  fontSize: 16,
  fontWeight: 600,
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const resultStyleByStatus: Record<string, React.CSSProperties> = {
  paid: { background: '#e8f7ee', color: '#116632', border: '1px solid #b5e3c6' },
  cancelled: { background: '#fdeeee', color: '#8f1f1f', border: '1px solid #f2c4c4' },
  chargeback: { background: '#fdf6e8', color: '#7a5410', border: '1px solid #ecd9ad' },
  error: { background: '#fdeeee', color: '#8f1f1f', border: '1px solid #f2c4c4' },
};

const resultBoxBaseStyle: React.CSSProperties = {
  marginTop: 8,
  padding: '10px 14px',
  borderRadius: 8,
  fontSize: 14,
  fontFamily: 'inherit',
};

const RESULT_MESSAGES: Record<InvoiceStatus, string> = {
  ready: 'Pago pendiente',
  paid: 'Pago exitoso',
  cancelled: 'Pago cancelado',
  chargeback: 'Pago revertido (chargeback)',
};

function toRecord(invoice: Invoice): PendingRecord {
  return {
    id: invoice.id,
    reference: invoice.reference,
    paymentUrl: invoice.paymentUrl,
    createdAt: invoice.createdAt,
    expirationDate: invoice.expirationDate,
  };
}

export function PalommaPaymentButton({
  invoice,
  apiKey,
  environment = 'production',
  createInvoice,
  getInvoice,
  pollIntervalMs = 3000,
  showResult = true,
  resume = true,
  popupWidth,
  popupHeight,
  onPaymentStart,
  onPaymentEnd,
  onError,
  onDismiss,
  children,
  className,
  style,
  disabled,
}: PalommaPaymentButtonProps) {
  const [phase, setPhase] = useState<Phase>({ name: 'idle' });
  const popupRef = useRef<Window | null>(null);
  const pollTimer = useRef<ReturnType<typeof setInterval>>();
  const closeWatcher = useRef<ReturnType<typeof setInterval>>();
  const settledInvoiceId = useRef<string>();

  const stopPolling = useCallback(() => {
    if (pollTimer.current !== undefined) {
      clearInterval(pollTimer.current);
      pollTimer.current = undefined;
    }
  }, []);

  const stopCloseWatcher = useCallback(() => {
    if (closeWatcher.current !== undefined) {
      clearInterval(closeWatcher.current);
      closeWatcher.current = undefined;
    }
  }, []);

  const closePopup = useCallback(() => {
    if (popupRef.current && !popupRef.current.closed) {
      popupRef.current.close();
    }
    popupRef.current = null;
  }, []);

  // On unmount: stop timers and close a still-open payment window. The
  // localStorage record is intentionally kept so the payment can resume.
  useEffect(
    () => () => {
      stopPolling();
      stopCloseWatcher();
      closePopup();
    },
    [stopPolling, stopCloseWatcher, closePopup],
  );

  const fetchInvoice = useCallback(
    (id: string): Promise<Invoice> => {
      if (getInvoice) return getInvoice(id);
      if (!apiKey) {
        return Promise.reject(
          new Error(
            'PalommaPaymentButton needs either an `apiKey` or a `getInvoice` callback to poll the payment status.',
          ),
        );
      }
      return apiGetInvoiceById({ apiKey, environment }, id);
    },
    [getInvoice, apiKey, environment],
  );

  const settle = useCallback(
    (latest: Invoice) => {
      if (settledInvoiceId.current === latest.id) return;
      settledInvoiceId.current = latest.id;
      stopPolling();
      stopCloseWatcher();
      closePopup();
      clearPending(latest.reference);
      setPhase({ name: 'done', invoice: latest });
      onPaymentEnd?.(latest);
    },
    [stopPolling, stopCloseWatcher, closePopup, onPaymentEnd],
  );

  /**
   * Polls the invoice until it settles. Runs independently of the popup (it
   * keeps going when the window is closed) and past the expiration date:
   * expiry locks the button but only a terminal status releases it.
   */
  const startPolling = useCallback(
    (record: PendingRecord) => {
      if (pollTimer.current !== undefined) return;
      let inFlight = false;
      const tick = async () => {
        if (inFlight) return;
        if (isExpired(record)) {
          setPhase((current) =>
            current.name === 'paying' || current.name === 'pending'
              ? { name: 'expired', record }
              : current,
          );
        }
        inFlight = true;
        try {
          const latest = await fetchInvoice(record.id);
          if (TERMINAL_STATUSES.includes(latest.status)) {
            settle(latest);
          }
        } catch {
          // Transient polling errors are ignored; the next tick retries.
        } finally {
          inFlight = false;
        }
      };
      pollTimer.current = setInterval(tick, pollIntervalMs);
      void tick();
    },
    [fetchInvoice, pollIntervalMs, settle],
  );

  const startCloseWatcher = useCallback(
    (record: PendingRecord) => {
      if (closeWatcher.current !== undefined) return;
      closeWatcher.current = setInterval(() => {
        if (!popupRef.current || !popupRef.current.closed) return;
        // Customer closed the window. The payment may still resolve at the
        // bank, so polling continues; the button just becomes re-clickable
        // (unless the invoice already expired, which keeps it locked).
        stopCloseWatcher();
        popupRef.current = null;
        setPhase((current) =>
          current.name === 'expired' ? current : { name: 'pending', record },
        );
        onDismiss?.();
      }, POPUP_CLOSE_CHECK_MS);
    },
    [stopCloseWatcher, onDismiss],
  );

  // Resume a payment that was pending before the last reload. An expired
  // record is not discarded: it resumes locked until its final status lands.
  useEffect(() => {
    if (!resume) return;
    const record = loadPending(invoice.reference);
    if (!record) return;
    setPhase((current) =>
      current.name === 'idle'
        ? { name: isExpired(record) ? 'expired' : 'pending', record }
        : current,
    );
    startPolling(record);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resume, invoice.reference]);

  const resumePayment = useCallback(
    (record: PendingRecord) => {
      const popup = openPaymentPopup({ width: popupWidth, height: popupHeight });
      if (!popup) {
        setPhase({ name: 'error', error: new Error(
          'El navegador bloqueó la ventana de pago. Permite las ventanas emergentes e inténtalo de nuevo.',
        ) });
        return;
      }
      popupRef.current = popup;
      popup.location.replace(record.paymentUrl);
      setPhase({ name: 'paying', record });
      startPolling(record);
      startCloseWatcher(record);
    },
    [popupWidth, popupHeight, startPolling, startCloseWatcher],
  );

  const handleClick = useCallback(async () => {
    // A pending invoice (in memory or persisted) is always resumed instead
    // of creating a duplicate.
    if (phase.name === 'expired') return;
    if (phase.name === 'paying' || phase.name === 'pending') {
      // The invoice may have expired between poll ticks; lock instead of
      // reopening a dead payment link.
      if (isExpired(phase.record)) {
        setPhase({ name: 'expired', record: phase.record });
        return;
      }
      resumePayment(phase.record);
      return;
    }
    if (resume) {
      const stored = loadPending(invoice.reference);
      if (stored) {
        if (isExpired(stored)) {
          setPhase({ name: 'expired', record: stored });
          startPolling(stored);
          return;
        }
        resumePayment(stored);
        return;
      }
    }

    // Open synchronously within the click gesture so popup blockers allow it;
    // it shows a loading screen until the invoice exists.
    const popup = openPaymentPopup({ width: popupWidth, height: popupHeight });
    popupRef.current = popup;
    setPhase({ name: 'creating' });

    try {
      if (!popup) {
        throw new Error(
          'El navegador bloqueó la ventana de pago. Permite las ventanas emergentes e inténtalo de nuevo.',
        );
      }

      const params: CreateInvoiceParams = {
        ...invoice,
        redirectUrl:
          invoice.redirectUrl ??
          (typeof window !== 'undefined' ? window.location.href : ''),
      };
      let created: Invoice;
      if (createInvoice) {
        created = await createInvoice(params);
      } else if (apiKey) {
        created = await apiCreateInvoice({ apiKey, environment }, params);
      } else {
        throw new Error(
          'PalommaPaymentButton needs either an `apiKey` or a `createInvoice` callback.',
        );
      }

      const record = toRecord(created);
      if (resume) savePending(record);
      onPaymentStart?.(created);

      if (popup.closed) {
        // Customer closed the loading window before the invoice was ready.
        // The invoice exists now, so track it as pending rather than
        // forgetting it and risking a duplicate.
        popupRef.current = null;
        setPhase({ name: 'pending', record });
        startPolling(record);
        onDismiss?.();
        return;
      }

      popup.location.replace(created.paymentUrl);
      setPhase({ name: 'paying', record });
      startPolling(record);
      startCloseWatcher(record);
    } catch (error) {
      closePopup();
      setPhase({ name: 'error', error });
      onError?.(error);
    }
  }, [
    phase,
    resume,
    invoice,
    createInvoice,
    apiKey,
    environment,
    popupWidth,
    popupHeight,
    resumePayment,
    onPaymentStart,
    onDismiss,
    startPolling,
    startCloseWatcher,
    closePopup,
    onError,
  ]);

  const busy =
    phase.name === 'creating' ||
    phase.name === 'paying' ||
    phase.name === 'expired';

  let result: { key: string; text: string } | null = null;
  if (phase.name === 'done') {
    result = { key: phase.invoice.status, text: RESULT_MESSAGES[phase.invoice.status] };
  } else if (phase.name === 'error') {
    const message =
      phase.error instanceof Error ? phase.error.message : 'Error procesando el pago';
    result = { key: 'error', text: message };
  }

  return (
    <div style={{ display: 'inline-block' }}>
      <button
        type="button"
        className={className}
        style={className ? style : { ...defaultButtonStyle, ...style }}
        onClick={handleClick}
        disabled={disabled || busy}
        aria-busy={busy}
      >
        {phase.name === 'creating'
          ? 'Cargando…'
          : phase.name === 'paying'
            ? 'Esperando el pago…'
            : phase.name === 'expired'
              ? 'Verificando el pago…'
              : phase.name === 'pending'
                ? 'Continuar pago'
                : children ?? 'Pagar'}
      </button>

      {showResult && result && (
        <div
          role="status"
          style={{ ...resultBoxBaseStyle, ...resultStyleByStatus[result.key] }}
        >
          {result.text}
        </div>
      )}
    </div>
  );
}
