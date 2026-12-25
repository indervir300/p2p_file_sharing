'use client';
import { useState } from 'react';
import { Upload } from 'lucide-react';
import Dialog from './Dialog';
import FileTable from './FileTable';
import { PickButtons, usePageDrop } from './FilePicker';
import { DeviceIcon } from './icons';
import { formatSize } from '@/utils/format';

const STATUS = {
  connecting: ['Connecting', 'text-warn bg-warn-soft'],
  connected: ['Connected', 'text-ok bg-ok-soft'],
  away: ['Reconnecting', 'text-warn bg-warn-soft'],
  ended: ['Disconnected', 'text-muted bg-chip'],
};

const NOTES = {
  connecting: () => 'Setting up an encrypted connection.',
  away: (name) => `${name} lost connection. Transfers continue when it returns.`,
  ended: (name) => `${name} left. Save anything you still need.`,
};

const sum = (list) => formatSize(list.reduce((total, t) => total + (t.size || 0), 0));

export default function Session({ state, store }) {
  const { link, transfers, autoSave } = state;
  const name = state.peerName || 'Other device';
  const [confirming, setConfirming] = useState(false);
  const ended = link.status === 'ended';
  const [label, tone] = STATUS[link.status];
  const done = transfers.filter((t) => t.status === 'done');

  const leave = () => {
    if (store.isBusy() || store.hasUnsaved()) setConfirming(true);
    else store.leave();
  };

  return (
    <>
      <div className="border-b border-line bg-band">
        <div className="wrap flex flex-wrap items-center gap-x-4 gap-y-3 py-5">
          <span className="flex size-12 shrink-0 max-sm:hidden items-center justify-center rounded-lg border border-line bg-surface text-muted"><DeviceIcon name={name} size={24} /></span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="truncate text-xl font-semibold sm:text-2xl">{name}</h1>
              <span role="status" className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
            </div>
            {NOTES[link.status] && <p className="mt-0.5 text-muted">{NOTES[link.status](name)}</p>}
          </div>
          {ended
            ? <button className="btn btn-primary" onClick={leave}>New transfer</button>
            : <button className="btn btn-danger" onClick={leave}>Disconnect</button>}
        </div>
      </div>

      <div className="wrap grid grid-cols-1 items-start gap-8 py-6 lg:grid-cols-[minmax(0,1fr)_18.5rem] lg:py-8">
        <div className="space-y-5">
          {!ended && <DropBar name={name} onAdd={store.addItems} roomy={!transfers.length} />}
          <FileTable transfers={transfers} store={store} ended={ended} />
        </div>

        <aside className="divide-y divide-line" aria-label="Session details">
          <section className="pb-5">
            <h2 className="text-base font-semibold">Connection</h2>
            <dl className="mt-3 space-y-2.5">
              <Detail label="Route">{link.mode === 'direct' ? 'Direct' : link.mode === 'relay' ? 'Through server' : 'None'}</Detail>
              <Detail label="Encryption">AES-256-GCM</Detail>
              <Detail label="Sent">{sum(done.filter((t) => t.direction === 'out'))}</Detail>
              <Detail label="Received">{sum(done.filter((t) => t.direction === 'in'))}</Detail>
            </dl>
            {link.mode === 'relay' && <p className="mt-3 text-muted">A direct route wasn’t possible, so transfers may be slower.</p>}
          </section>
          {!ended && link.checkCode && (
            <section className="py-5">
              <h2 className="text-base font-semibold">Security number</h2>
              <p className="mt-2 font-mono text-2xl font-semibold tracking-wider">{link.checkCode}</p>
              <p className="mt-1 text-muted">This should match on both devices.</p>
            </section>
          )}
          <section className="py-5">
            <label className="flex cursor-pointer items-start justify-between gap-4">
              <span>
                <span className="block text-base font-semibold">Save automatically</span>
                <span className="mt-1 block text-muted">Received files go to your downloads.</span>
              </span>
              <input type="checkbox" role="switch" className="switch mt-0.5" checked={autoSave} onChange={(event) => store.setAutoSave(event.target.checked)} />
            </label>
          </section>
        </aside>
      </div>

      {confirming && (
        <Dialog title="Leave this session?" onClose={() => setConfirming(false)}>
          <p className="text-base text-muted">
            {store.isBusy() ? 'Transfers in progress will stop. ' : ''}
            {store.hasUnsaved() ? 'Received files you haven’t saved will be removed.' : ''}
          </p>
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button className="btn btn-default" onClick={() => setConfirming(false)}>Stay</button>
            <button className="btn btn-danger" onClick={store.leave}>Leave</button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function Detail({ label, children }) {
  return <div className="flex justify-between gap-4"><dt className="text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>;
}

function DropBar({ name, onAdd, roomy }) {
  const dragging = usePageDrop(onAdd);
  return (
    <section
      aria-label="Send files"
      className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl border border-dashed px-5 transition-colors ${roomy ? 'flex-col justify-center py-12 text-center' : 'justify-between py-4'} ${dragging ? 'border-link bg-link-soft' : 'border-control bg-surface'}`}
    >
      <div className={`flex min-w-0 items-center gap-3 ${roomy ? 'flex-col' : ''}`}>
        <Upload size={roomy ? 30 : 20} strokeWidth={1.6} className="shrink-0 text-link" aria-hidden="true" />
        <p className={`min-w-0 font-semibold break-words ${roomy ? 'text-lg' : 'text-base'}`}>
          {dragging ? 'Drop to send' : (
            <><span className="hidden pointer-fine:inline">Drag files here to send to {name}</span><span className="pointer-fine:hidden">Send files to {name}</span></>
          )}
        </p>
      </div>
      <PickButtons onAdd={onAdd} primary className={roomy ? 'justify-center' : ''} />
    </section>
  );
}
