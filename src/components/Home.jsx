'use client';
import { useState } from 'react';
import { ArrowRight, Pencil } from 'lucide-react';

const STEPS = [
  ['Open this page on both devices', 'Phone, tablet or computer. There is nothing to install and no account.'],
  ['Connect them', 'Pick the device from the list, or use a code when it’s on another network.'],
  ['Send files either way', 'Keep both pages open until each file shows as delivered.'],
];

export default function Home({ state, store }) {
  const { online, peers, nickname } = state;
  const [code, setCode] = useState('');
  const ready = Boolean(online);

  return (
    <>
      <div className="max-w-2xl">
        <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-[2.75rem] sm:leading-[1.1]">
          Send files straight to another device
        </h1>
        <p className="mt-3 text-lg text-muted">
          Files are encrypted on your device and are never stored on a server.
        </p>
      </div>

      <div className="mt-8 grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <section className="panel p-5 sm:p-7" aria-labelledby="code-title">
          <h2 id="code-title" className="text-xl font-bold">Connect with a code</h2>
          <p className="mt-1 text-muted">Works on any network, near or far.</p>

          <button className="btn btn-primary mt-5 w-full" disabled={!ready} onClick={store.host}>
            {ready ? 'Create a code' : 'Connecting…'}
          </button>

          <form
            className="mt-6 border-t border-line pt-6"
            onSubmit={(event) => { event.preventDefault(); if (code.length === 6) store.join(code); }}
          >
            <label htmlFor="code" className="font-semibold">Have a code from the other device?</label>
            <div className="mt-2 flex gap-3">
              <input
                id="code"
                className="field text-lg font-semibold tracking-[0.2em] uppercase placeholder:tracking-normal placeholder:normal-case placeholder:font-normal"
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6))}
                placeholder="6 characters"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
              />
              <button className="btn btn-secondary" disabled={!ready || code.length !== 6}>Join</button>
            </div>
          </form>
        </section>

        <section className="panel" aria-labelledby="nearby-title">
          <div className="border-b border-line p-5 sm:px-7 sm:py-6">
            <h2 id="nearby-title" className="text-xl font-bold">On your network</h2>
            <DeviceName key={nickname} nickname={nickname} onSave={store.setNickname} />
          </div>
          {peers.length ? (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto">
              {peers.map((peer) => (
                <li key={peer.id}>
                  <button
                    className="group flex min-h-15 w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-sunken sm:px-7"
                    onClick={() => store.invitePeer(peer)}
                  >
                    <span className="truncate font-semibold">{peer.nickname}</span>
                    <span className="flex shrink-0 items-center gap-1.5 text-[0.9375rem] font-semibold text-accent">
                      Connect <ArrowRight size={17} aria-hidden="true" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-5 text-muted sm:px-7 sm:py-6">
              No other devices yet. Open this page on a device using the same Wi-Fi and it will appear here.
            </p>
          )}
        </section>
      </div>

      <section className="mt-12 border-t border-line pt-8" aria-labelledby="how-title">
        <h2 id="how-title" className="text-xl font-bold">How it works</h2>
        <ol className="mt-4 grid gap-6 sm:grid-cols-3 sm:gap-8">
          {STEPS.map(([title, text]) => (
            <li key={title}>
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-1 text-[0.9375rem] text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

function DeviceName({ nickname, onSave }) {
  const [draft, setDraft] = useState(null);

  if (draft === null) {
    return (
      <p className="mt-1 flex min-h-10 items-center gap-1 text-muted">
        <span className="truncate">This device: <strong className="font-semibold text-ink">{nickname || '…'}</strong></span>
        <button className="btn-icon" onClick={() => setDraft(nickname)} aria-label="Change device name"><Pencil size={16} /></button>
      </p>
    );
  }
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={(event) => { event.preventDefault(); onSave(draft); setDraft(null); }}
      onKeyDown={(event) => { if (event.key === 'Escape') setDraft(null); }}
    >
      <input
        className="field" aria-label="Device name" autoFocus maxLength={24}
        value={draft} onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
      />
      <button className="btn btn-secondary" disabled={!draft.trim()}>Save</button>
    </form>
  );
}
