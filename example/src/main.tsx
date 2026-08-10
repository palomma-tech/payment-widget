import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PalommaPaymentButton } from '@palomma/payment-widget';

// The reference works like an order id: stable for the current payment (so
// reloads resume the same invoice) and rotated once a payment finishes.
function getDemoReference(): string {
  let ref = localStorage.getItem('demo-order-ref');
  if (!ref) {
    ref = `DEMO-${Date.now()}`;
    localStorage.setItem('demo-order-ref', ref);
  }
  return ref;
}

function App() {
  const [reference] = useState(getDemoReference);
  return (
    <PalommaPaymentButton
      invoice={{
        reference,
        amount: 50000,
        description: 'Demo del widget',
        customerDocumentNumber: '900123456',
      }}
      apiKey={import.meta.env.VITE_PALOMMA_SANDBOX_KEY}
      environment="sandbox"
      pollIntervalMs={1500}
      onPaymentEnd={(inv) => {
        console.log('payment ended:', inv.status);
        localStorage.removeItem('demo-order-ref');
      }}
      onDismiss={() => console.log('popup closed, payment still pending')}
    >
      Pagar con Palomma
    </PalommaPaymentButton>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
