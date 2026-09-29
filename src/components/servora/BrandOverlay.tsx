export function BrandOverlay() {
  return (
    <div
      id="brand-centerpiece"
      className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex flex-col items-center justify-center text-center pointer-events-none z-20 px-3 sm:px-4"
    >
      <h1
        id="servora-title"
        className="title-servora text-brand-cream text-[clamp(44px,14.5vw,72px)] sm:text-[115px] md:text-[160px] lg:text-[210px] xl:text-[235px] font-bold tracking-tight transform -translate-y-1 sm:-translate-y-2.5 md:-translate-y-4 select-none drop-shadow-2xl max-w-full truncate overflow-visible"
      >
        SERVORA
      </h1>

      <p
        id="servora-tagline"
        className="text-brand-muted font-sans text-[clamp(8px,2.4vw,11px)] sm:text-[14px] md:text-[17px] font-normal tracking-[0.2em] sm:tracking-[0.25em] md:tracking-[0.38em] uppercase transform sm:-translate-y-1 md:-translate-y-2 opacity-95 select-none whitespace-nowrap"
      >
        RUN EVERY SERVICE MATTERS.
      </p>
    </div>
  );
}