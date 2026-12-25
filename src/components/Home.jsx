import TransferCard from './TransferCard';

export default function Home({ state, store }) {
  return (
    <section className="flex flex-1 items-center bg-band">
      <div className="wrap grid grid-cols-1 items-center gap-x-16 gap-y-7 py-8 max-lg:max-w-[37rem] sm:py-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,35rem)]">
        <div>
          <h1 className="text-[2.25rem] leading-[1.08] font-semibold tracking-[-0.03em] text-balance sm:text-5xl lg:text-[4.25rem]">
            Send any file to any device
          </h1>
          <p className="mt-3 text-base text-muted sm:mt-5 sm:text-xl">Direct, encrypted, no account.</p>
        </div>
        <TransferCard state={state} store={store} />
      </div>
    </section>
  );
}
