'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { AppStore } from '@/lib/app-store';
import Header from './Header';
import Home from './Home';
import Waiting from './Waiting';
import Session from './Session';
import Dialog from './Dialog';

export default function App() {
  const [store] = useState(() => new AppStore());
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getServerState);
  const { phase, error, invite, toast } = state;

  useEffect(() => store.start(), [store]);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }, []);

  return (
    <div className="flex min-h-dvh flex-col">
      <Header online={state.online} />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        {!state.secure && (
          <p role="alert" className="mb-6 rounded-lg bg-danger-soft px-4 py-3 text-danger">
            Vault Drop needs a secure connection to encrypt files. Open this page with https:// in the address.
          </p>
        )}
        {error && (
          <div role="alert" className="mb-6 flex items-center justify-between gap-3 rounded-lg bg-danger-soft py-1.5 pl-4 pr-2 text-danger">
            <span>{error}</span>
            <button className="btn-icon text-danger" onClick={store.dismissError} aria-label="Dismiss message"><X size={18} /></button>
          </div>
        )}
        {phase === 'home' && <Home state={state} store={store} />}
        {['hosting', 'inviting', 'joining'].includes(phase) && <Waiting state={state} store={store} />}
        {phase === 'session' && <Session state={state} store={store} />}
      </main>

      {invite && (
        <Dialog title={`${invite.nickname} wants to connect`} onClose={store.declineInvite}>
          <p className="text-muted">
            Accept only if you know this device. You’ll be able to send files to each other.
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <button className="btn btn-secondary" onClick={store.declineInvite}>Decline</button>
            <button className="btn btn-primary" onClick={store.acceptInvite}>Accept</button>
          </div>
        </Dialog>
      )}

      <div role="status" className="pointer-events-none fixed inset-x-4 bottom-5 z-50 flex justify-center">
        {toast && (
          <p key={toast.id} className="toast max-w-full truncate rounded-lg bg-ink px-4 py-2.5 text-[0.9375rem] font-medium text-canvas">
            {toast.text}
          </p>
        )}
      </div>
    </div>
  );
}
