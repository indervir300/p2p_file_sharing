'use client';
import { useRef, useState } from 'react';
import { Pencil, Upload, X } from 'lucide-react';
import { formatSize } from '@/utils/format';
import { PickButtons, usePageDrop } from './FilePicker';
import { DeviceIcon, FileIcon } from './icons';

export default function TransferCard({ state, store }) {
  const [tab, setTab] = useState('send');
  const add = useRef((items) => { setTab('send'); store.addItems(items); }).current;
  const dragging = usePageDrop(add);
  const { online, staged } = state;

  return (
    <div className="card overflow-hidden shadow-[var(--card-shadow)]">
      <div role="tablist" aria-label="What do you want to do?" className="flex border-b border-line px-2">
        {[['send', 'Send'], ['receive', 'Receive']].map(([id, label]) => (
          <button key={id} id={`tab-${id}`} role="tab" aria-selected={tab === id} aria-controls="transfer-panel" className="tab text-base" onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      <div id="transfer-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="p-4 sm:p-5">
        {tab === 'send'
          ? <Send staged={staged} online={online} dragging={dragging} onAdd={add} store={store} />
          : <Receive online={online} onJoin={store.join} />}
      </div>
      <Nearby state={state} store={store} />
    </div>
  );
}

function Send({ staged, online, dragging, onAdd, store }) {
  const total = staged.reduce((sum, item) => sum + (item.size || 0), 0);
  return (
    <>
      <div className={`rounded-lg border border-dashed transition-colors ${dragging ? 'border-link bg-link-soft' : 'border-control bg-inset'}`}>
        {staged.length ? (
          <>
            <StagedList items={staged} onRemove={store.unstage} />
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line p-3">
              <p className="pl-1 text-muted">{staged.length} {staged.length === 1 ? 'item' : 'items'}{total ? `, ${formatSize(total)}` : ''}</p>
              <PickButtons onAdd={onAdd} />
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center px-4 py-10 text-center">
            <Upload size={28} strokeWidth={1.5} className="text-link" aria-hidden="true" />
            <p className="mt-3 text-base font-semibold">
              {dragging ? 'Drop to add' : <><span className="hidden pointer-fine:inline">Drag files or folders here</span><span className="pointer-fine:hidden">Add files to send</span></>}
            </p>
            <PickButtons onAdd={onAdd} className="mt-4 justify-center" />
          </div>
        )}
      </div>
      <button className="btn btn-primary btn-lg mt-4 w-full" disabled={!online} onClick={store.host}>
        {online ? 'Create a share link' : 'Connecting…'}
      </button>
    </>
  );
}

export function StagedList({ items, onRemove }) {
  return (
    <ul className="max-h-44 divide-y divide-line-soft overflow-y-auto">
      {items.map((item) => (
        <li key={item.id} className="flex min-h-11 items-center gap-3 py-1 pr-2 pl-4">
          <FileIcon name={item.name} mime={item.mime} folder={Boolean(item.folder)} />
          <span className="min-w-0 flex-1 truncate font-medium" title={item.name}>{item.name}</span>
          <span className="shrink-0 text-muted">{item.folder ? 'Folder' : formatSize(item.size)}</span>
          {onRemove && <button className="icon-btn" onClick={() => onRemove(item.id)} aria-label={`Remove ${item.name}`}><X size={16} /></button>}
        </li>
      ))}
    </ul>
  );
}

function Receive({ online, onJoin }) {
  const [code, setCode] = useState('');
  return (
    <form onSubmit={(event) => { event.preventDefault(); if (code.length === 6) onJoin(code); }}>
      <label htmlFor="code" className="text-base font-semibold">Enter the code from the other device</label>
      <p className="mt-1 text-muted">It has 6 letters and numbers. If you got a link, just open it instead.</p>
      <CodeInput value={code} onChange={setCode} />
      <button className="btn btn-primary btn-lg w-full" disabled={!online || code.length !== 6}>Connect</button>
    </form>
  );
}

/** One real input drawn as six cells, so paste and autofill still work. */
function CodeInput({ value, onChange }) {
  return (
    <div className="group relative my-5">
      <div aria-hidden="true" className="grid grid-cols-6 gap-2">
        {Array.from({ length: 6 }, (_, index) => (
          <span
            key={index}
            className={`flex h-15 items-center justify-center rounded-lg border border-control bg-canvas font-mono text-2xl font-semibold ${index === Math.min(value.length, 5) ? 'group-focus-within:border-link group-focus-within:ring-1 group-focus-within:ring-link' : ''}`}
          >
            {value[index]}
          </span>
        ))}
      </div>
      <input
        id="code" autoFocus value={value} autoComplete="off" autoCapitalize="characters" spellCheck={false}
        onChange={(event) => onChange(event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6))}
        className="absolute inset-0 w-full cursor-text text-base opacity-0"
      />
    </div>
  );
}

function Nearby({ state, store }) {
  const { peers, nickname, staged } = state;
  return (
    <section className="border-t border-line bg-strip" aria-labelledby="nearby">
      <div className="flex min-h-13 items-center justify-between gap-4 px-4 sm:px-5">
        <h2 id="nearby" className="shrink-0 font-semibold">Nearby devices {peers.length > 0 && <span className="count ml-1">{peers.length}</span>}</h2>
        <DeviceName key={nickname} nickname={nickname} onSave={store.setNickname} />
      </div>
      {peers.length ? (
        <ul className="max-h-40 divide-y divide-line-soft overflow-y-auto border-t border-line-soft">
          {peers.map((peer) => (
            <li key={peer.id} className="flex min-h-14 items-center gap-3 px-4 sm:px-5">
              <span className="text-muted"><DeviceIcon name={peer.nickname} size={20} /></span>
              <span className="min-w-0 flex-1 truncate font-medium">{peer.nickname}</span>
              <button className="btn btn-default" onClick={() => store.invitePeer(peer)} aria-label={`${staged.length ? 'Send to' : 'Connect to'} ${peer.nickname}`}>
                {staged.length ? 'Send' : 'Connect'}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-4 text-muted sm:px-5">Open Vault Drop on another device on this Wi-Fi to see it here.</p>
      )}
    </section>
  );
}

function DeviceName({ nickname, onSave }) {
  const [draft, setDraft] = useState(null);
  if (draft === null) {
    return (
      <button className="flex min-h-9 min-w-0 items-center gap-1.5 rounded-md text-muted hover:text-ink" onClick={() => setDraft(nickname)} aria-label={`Your device name is ${nickname}. Change it`}>
        <span className="truncate">You: {nickname || '…'}</span><Pencil size={14} className="shrink-0" aria-hidden="true" />
      </button>
    );
  }
  return (
    <form
      className="flex min-w-0 gap-2 py-2"
      onSubmit={(event) => { event.preventDefault(); onSave(draft); setDraft(null); }}
      onKeyDown={(event) => { if (event.key === 'Escape') setDraft(null); }}
    >
      <input
        className="input" aria-label="Your device name" autoFocus maxLength={24} value={draft}
        onChange={(event) => setDraft(event.target.value)} onFocus={(event) => event.target.select()}
      />
      <button className="btn btn-default" disabled={!draft.trim()}>Save</button>
    </form>
  );
}
