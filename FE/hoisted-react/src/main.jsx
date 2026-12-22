import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import App from './App.jsx';
import { ConfirmHost } from './components/confirm-host.jsx';
import { queryClient } from './lib/query-client';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <App />
        <ConfirmHost />
        <Toaster
          richColors
          position="bottom-right"
          // Neo-brutalism: viền đậm + bóng cứng cho toast (ghi đè style mặc định của sonner)
          toastOptions={{ classNames: { toast: '!rounded-lg !border !border-[rgb(var(--edge))] !shadow-lg !font-sans !font-medium' } }}
        />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
