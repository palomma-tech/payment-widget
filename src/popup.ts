export interface PopupSize {
  width?: number;
  height?: number;
}

const LOADING_DOCUMENT = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <title>Palomma</title>
    <style>
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        font-family: system-ui, sans-serif;
        background: #f6f6fb;
        color: #3a3a4a;
      }
      .box { text-align: center; }
      .spinner {
        width: 36px;
        height: 36px;
        margin: 0 auto 16px;
        border: 4px solid #ddd8fb;
        border-top-color: #5b3df5;
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
      @keyframes spin { to { transform: rotate(360deg); } }
    </style>
  </head>
  <body>
    <div class="box">
      <div class="spinner"></div>
      <p>Preparando tu pago…</p>
    </div>
  </body>
</html>`;

/**
 * Opens a centered popup window showing a loading screen. Must be called
 * synchronously inside a user gesture (click handler) so popup blockers
 * allow it; navigate it to the payment URL once the invoice exists.
 */
export function openPaymentPopup(size?: PopupSize): Window | null {
  const width = size?.width ?? 480;
  const height = size?.height ?? 760;

  const screenLeft = window.screenLeft ?? window.screenX ?? 0;
  const screenTop = window.screenTop ?? window.screenY ?? 0;
  const outerWidth = window.outerWidth || document.documentElement.clientWidth;
  const outerHeight = window.outerHeight || document.documentElement.clientHeight;
  const left = Math.max(0, Math.round(screenLeft + (outerWidth - width) / 2));
  const top = Math.max(0, Math.round(screenTop + (outerHeight - height) / 2));

  const popup = window.open(
    '',
    'palomma-payment',
    `popup=yes,width=${width},height=${height},left=${left},top=${top}`,
  );

  if (popup) {
    try {
      popup.document.write(LOADING_DOCUMENT);
      popup.document.close();
    } catch {
      // If the loading screen can't be written the popup still works;
      // it just stays blank until the payment page loads.
    }
  }

  return popup;
}
