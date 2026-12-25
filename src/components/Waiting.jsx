'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';
import { PickButtons, usePageDrop } from './FilePicker';
import { StagedList } from './TransferCard';
import { DeviceIcon } from './icons';

export default function Waiting({ state, store }) {
  const { phase, peerName, nickname } = state;
  if (phase === 'hosting') return <ShareLink state={state} store={store} />;

  return (
    <section className="wrap flex max-w-lg flex-1 flex-col items-center justify-center py-12 text-center">
      <div className="flex w-full max-w-xs items-center gap-4" aria-hidden="true">
        <span className="flex size-16 items-center justify-center rounded-xl border border-line bg-surface"><DeviceIcon name={nickname} size={28} /></span>
        <svg viewBox="0 0 100 4" preserveAspectRatio="none" className="h-1 flex-1"><path d="M0 2h100" stroke="var(--link)" strokeWidth="3" className="flow" vectorEffect="non-scaling-stroke" /></svg>
        <span className="flex size-16 items-center justify-center rounded-xl border border-line bg-surface"><DeviceIcon name={peerName} size={28} /></span>
      </div>
      <h1 className="mt-8 text-2xl font-semibold tracking-tight text-balance break-words">
        {phase === 'inviting' ? `Waiting for ${peerName} to accept` : `Connecting${peerName ? ` to ${peerName}` : ''}`}
      </h1>
      <p className="mt-2 text-base text-muted">
        {phase === 'inviting' ? 'A request is showing on that device.' : 'This usually takes a few seconds.'}
      </p>
      <button className="btn btn-default mt-8" onClick={store.leave}>Cancel</button>
    </section>
  );
}

function ShareLink({ state, store }) {
  const { code, staged } = state;
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const field = useRef(null);
  const link = code ? `${window.location.origin}/#join=${code}` : '';
  const dragging = usePageDrop(store.addItems);

  useEffect(() => { setCanShare(Boolean(navigator.share) && navigator.maxTouchPoints > 0); }, []);
  useEffect(() => {
    if (!link) return undefined;
    let active = true;
    import('qrcode')
      .then(({ default: QRCode }) => QRCode.toString(link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }))
      .then((svg) => { if (active) setQr(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`); })
      .catch(() => {});
    return () => { active = false; };
  }, [link]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { field.current?.select(); /* clipboard blocked: ready for Ctrl+C */ }
  };

  return (
    <div className="wrap max-w-4xl py-8 sm:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-[-0.02em]">Connect the other device</h1>
          <p className="mt-2 text-base text-muted">Use any of these. Keep this page open until it joins.</p>
        </div>
        <button className="btn btn-default" onClick={store.leave}>Cancel</button>
      </div>

      <div className="card mt-6 grid grid-cols-1 overflow-hidden md:grid-cols-[1fr_17.5rem]">
        <div className="divide-y divide-line">
          <div className="p-5 sm:p-7">
            <label htmlFor="share-link" className="text-base font-semibold">Send this link</label>
            <div className="mt-3 flex gap-2">
              <input id="share-link" ref={field} readOnly value={link} className="input bg-inset font-mono" onFocus={(event) => event.target.select()} />
              <button className="btn btn-primary" onClick={copy} disabled={!code}>
                {copied ? <Check size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy'}
              </button>
              {canShare && (
                <button className="btn btn-default" aria-label="Share link" disabled={!code} onClick={() => navigator.share({ title: 'Vault Drop', url: link }).catch(() => {})}><Share2 size={16} /></button>
              )}
            </div>
          </div>
          <div className="p-5 sm:p-7">
            <h2 className="text-base font-semibold">Or enter this code under Receive</h2>
            <p className="mt-3 grid max-w-md grid-cols-6 gap-2" aria-label={code.split('').join(' ')}>
              {Array.from({ length: 6 }, (_, index) => (
                <span key={index} aria-hidden="true" className="flex h-14 items-center justify-center rounded-lg border border-line bg-inset font-mono text-2xl font-semibold sm:h-16 sm:text-3xl">{code[index]}</span>
              ))}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-center justify-center gap-4 border-t border-line bg-strip p-7 md:border-t-0 md:border-l">
          <div className="size-48 rounded-lg bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {qr && <img src={qr} alt="QR code that opens the link" className="size-full" />}
          </div>
          <p className="font-semibold">Or scan with a phone</p>
        </div>
      </div>

      <section className={`card mt-6 overflow-hidden ${dragging ? 'border-link' : ''}`} aria-labelledby="ready">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-strip px-4 py-3">
          <h2 id="ready" className="font-semibold">{staged.length ? 'Sent as soon as it joins' : 'No files added yet'}</h2>
          <PickButtons onAdd={store.addItems} />
        </div>
        {staged.length > 0 && <div className="border-t border-line"><StagedList items={staged} onRemove={store.unstage} /></div>}
      </section>
    </div>
  );
}
