'use client';
import { useEffect, useState } from 'react';
import { Check, Copy, Share2 } from 'lucide-react';

export default function Waiting({ state, store }) {
  const { phase, code, peerName } = state;

  if (phase === 'hosting') return <ShareCode code={code} onCancel={store.leave} />;

  return (
    <section className="panel mx-auto max-w-md p-6 text-center sm:p-8">
      <h1 className="text-2xl font-bold text-balance break-words">
        {phase === 'inviting' ? `Waiting for ${peerName} to accept` : `Connecting${peerName ? ` to ${peerName}` : ''}`}
      </h1>
      <p className="mt-2 text-muted">
        {phase === 'inviting' ? 'A request is showing on that device.' : 'This usually takes a few seconds.'}
      </p>
      <div className="mt-6 h-1 overflow-hidden rounded-sm bg-sunken"><div className="indeterminate h-full w-1/3 bg-accent" /></div>
      <button className="btn btn-secondary mt-7" onClick={store.leave}>Cancel</button>
    </section>
  );
}

function ShareCode({ code, onCancel }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  const [canShare, setCanShare] = useState(false);
  const link = code ? `${window.location.origin}/#join=${code}` : '';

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
    } catch { /* clipboard blocked: the code is still on screen */ }
  };

  return (
    <section className="panel mx-auto grid max-w-3xl gap-8 p-6 sm:grid-cols-[1fr_auto] sm:items-center sm:p-9">
      <div>
        <h1 className="text-2xl font-bold">Enter this code on the other device</h1>
        <p className="my-6 text-[2.75rem] leading-none font-bold tracking-[0.12em] text-accent tabular-nums sm:text-6xl" aria-label={code.split('').join(' ')}>
          {code || '······'}
        </p>
        <p className="text-muted">Or scan the QR code, or open the link there. Keep this page open until it connects.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button className="btn btn-primary" onClick={copy} disabled={!code}>
            {copied ? <Check size={18} /> : <Copy size={18} />}{copied ? 'Copied' : 'Copy link'}
          </button>
          {canShare && (
            <button className="btn btn-secondary" disabled={!code} onClick={() => navigator.share({ title: 'Vault Drop', url: link }).catch(() => {})}>
              <Share2 size={18} />Share
            </button>
          )}
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        </div>
      </div>
      <div className="size-52 justify-self-center rounded-lg border border-line bg-white p-3.5">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {qr && <img src={qr} alt="QR code that opens the join link" className="size-full" />}
      </div>
    </section>
  );
}
