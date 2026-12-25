'use client';
import { ChevronDown } from 'lucide-react';
import TransferCard from './TransferCard';
import { DeviceIcon, Logo } from './icons';

const STEPS = [
  ['Add your files', 'Drop in photos, videos, documents or whole folders. Folders are zipped for you.'],
  ['Pick a device or share a link', 'Devices on your Wi-Fi are listed. For anyone else, send the link, QR code or 6-character code.'],
  ['It arrives as you watch', 'Files start moving as soon as the other device joins. Either side can send more.'],
];

const FACTS = [
  ['Encrypted before it leaves', 'Each session creates new keys on your two devices. Files are locked with AES-256-GCM before they are sent.'],
  ['Not stored on our server', 'The server introduces the two devices. If it has to pass data along, that data stays encrypted and is not kept.'],
  ['A number you can compare', 'Both screens show the same security number, so you can check you reached the right device.'],
];

const QUESTIONS = [
  ['Is there a file size limit?', 'We don’t set one. Very large files depend on the free space and memory of the receiving device.'],
  ['Do both devices need to stay open?', 'Yes. Nothing is uploaded to wait for later, so keep both pages open until each file says it was delivered.'],
  ['What if the connection drops?', 'The transfer continues from where it stopped once both devices are back.'],
  ['Why is my transfer slow?', 'Some networks block direct connections. Files then go through our server, still encrypted, which is slower. Using the same Wi-Fi usually helps.'],
  ['Does the other person need an account or an app?', 'No. They only need a current web browser.'],
];

export default function Home({ state, store }) {
  return (
    <>
      <section className="border-b border-line bg-band">
        <div className="wrap grid grid-cols-1 items-center gap-x-16 gap-y-8 py-8 sm:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,35rem)] lg:py-20">
          <div>
            <h1 className="text-[2.25rem] leading-[1.08] font-semibold tracking-[-0.03em] text-balance sm:text-5xl lg:text-[4.25rem]">
              Send any file to any device
            </h1>
            <p className="mt-4 max-w-md text-base text-muted sm:mt-5 sm:text-xl sm:leading-relaxed">
              Straight from your browser to theirs. Encrypted, with no account and nothing to install.
            </p>
          </div>
          <TransferCard state={state} store={store} />
        </div>
      </section>

      <section id="how" className="wrap py-16 sm:py-24">
        <h2 className="text-3xl font-semibold tracking-[-0.02em] sm:text-4xl">How it works</h2>
        <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-12">
          {STEPS.map(([title, text], index) => (
            <li key={title} className="border-t-2 border-link pt-5">
              <h3 className="text-lg font-semibold">{index + 1}. {title}</h3>
              <p className="mt-2 text-base text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="security" className="border-y border-line bg-band">
        <div className="wrap grid grid-cols-1 items-center gap-12 py-16 sm:py-24 lg:grid-cols-2 lg:gap-20">
          <div>
            <h2 className="text-3xl font-semibold tracking-[-0.02em] text-balance sm:text-4xl">Your files take the short way</h2>
            <dl className="mt-8 space-y-6">
              {FACTS.map(([title, text]) => (
                <div key={title}>
                  <dt className="text-lg font-semibold">{title}</dt>
                  <dd className="mt-1 text-base text-muted">{text}</dd>
                </div>
              ))}
            </dl>
          </div>
          <RouteDiagram />
        </div>
      </section>

      <section id="questions" className="wrap grid grid-cols-1 gap-8 py-16 sm:py-24 lg:grid-cols-[1fr_2fr]">
        <h2 className="text-3xl font-semibold tracking-[-0.02em] sm:text-4xl">Questions</h2>
        <div className="divide-y divide-line border-y border-line">
          {QUESTIONS.map(([question, answer]) => (
            <details key={question} className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 text-base font-semibold hover:text-link">
                {question}
                <ChevronDown size={18} className="shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="max-w-2xl pb-6 text-base text-muted">{answer}</p>
            </details>
          ))}
        </div>
      </section>

      <footer className="border-t border-line">
        <p className="wrap flex items-center gap-2 py-8 text-muted"><Logo className="h-5 w-auto" />Vault Drop</p>
      </footer>
    </>
  );
}

function RouteDiagram() {
  return (
    <figure className="card px-5 py-8 sm:px-10 sm:py-12">
      <div className="mx-auto w-fit rounded-lg border border-dashed border-control px-4 py-2 text-center">
        <p className="font-semibold">Server</p>
        <p className="text-muted">introduces the devices</p>
      </div>
      <svg viewBox="0 0 400 70" className="block w-full" fill="none" aria-hidden="true">
        <path d="M165 6 60 64M235 6l105 58" stroke="var(--control)" strokeWidth="1.5" strokeDasharray="3 5" />
      </svg>
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3">
        <Node name="Laptop" />
        <div className="text-center">
          <svg viewBox="0 0 200 12" preserveAspectRatio="none" className="h-3 w-full" fill="none" aria-hidden="true">
            <path d="M0 6h200" stroke="var(--link)" strokeWidth="3" className="flow" vectorEffect="non-scaling-stroke" />
          </svg>
          <p className="mt-1 font-semibold text-link">Encrypted files</p>
        </div>
        <Node name="Phone" />
      </div>
      <figcaption className="sr-only">Files travel directly between the two devices. The server only introduces them.</figcaption>
    </figure>
  );
}

function Node({ name }) {
  return (
    <div className="flex flex-col items-center gap-2 font-semibold">
      <span className="flex size-16 items-center justify-center rounded-xl border border-line bg-inset sm:size-20"><DeviceIcon name={name} size={32} /></span>
      {name}
    </div>
  );
}
