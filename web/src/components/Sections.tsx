import {useEffect, useState, type MouseEvent, type ReactNode} from 'react';
import {closing, fits, hero, links, nav, rules, safety, telegram} from '../content';
import {useFitText} from '../hooks/useFitText';
import {useReveals} from '../hooks/useReveals';
import {scrollToHash} from '../lib/scroll';

function go(e: MouseEvent<HTMLAnchorElement>, then?: () => void) {
  const hash = e.currentTarget.getAttribute('href');
  if (!hash?.startsWith('#')) return;
  e.preventDefault();
  then?.();
  scrollToHash(hash);
}

/** The mark: a standing stone with the boundary line across its foot. */
function Mark({className = ''}: {className?: string}) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
      <rect x="7" y="2.5" width="10" height="16" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="M2 18.5h20" stroke="var(--color-phos)" strokeWidth="1.6" />
    </svg>
  );
}

function Pill({href, children, primary = false}: {href: string; children: ReactNode; primary?: boolean}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-2 rounded-full px-5 py-3 text-[0.9375rem] font-medium transition-colors duration-200 ${
        primary ? 'bg-phos text-ink hover:bg-stone' : 'text-stone ring-1 ring-stone/30 hover:ring-stone'
      }`}
    >
      {children}
      <span aria-hidden="true">→</span>
    </a>
  );
}

function Eyebrow({children}: {children: ReactNode}) {
  return <p className="font-mono text-label text-phos uppercase">{children}</p>;
}

export function Header() {
  const [open, setOpen] = useState(false);
  return (
    <header className="fixed inset-x-0 top-0 z-50 bg-gradient-to-b from-ink via-ink/85 to-transparent pb-6 text-white">
      <div className="flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-5 md:px-[5vw]">
        <a href="#top" onClick={(e) => go(e)} className="flex items-center gap-2.5" aria-label="Horoi, back to top">
          <Mark className="size-5" />
          <span className="font-display text-[1.0625rem] tracking-[0.28em]">HOROI</span>
        </a>
        <nav aria-label="Primary" className="hidden items-center gap-8 md:flex">
          {nav.map((item) => (
            <a key={item.href} href={item.href} onClick={(e) => go(e)} className="font-mono text-label text-white/75 uppercase transition-colors duration-200 hover:text-white">
              {item.label}
            </a>
          ))}
          <a href={links.bot} target="_blank" rel="noopener noreferrer" className="font-mono text-label text-white uppercase underline decoration-white/40 underline-offset-4 hover:decoration-white">
            Telegram bot
          </a>
        </nav>
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="menu" className="font-mono text-label uppercase md:hidden">
          {open ? 'Close' : 'Menu'}
        </button>
      </div>
      <div id="menu" inert={!open} className={`fixed inset-0 -z-10 flex flex-col justify-center gap-6 bg-black px-6 transition-opacity duration-300 md:hidden ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        {nav.map((item, i) => (
          <a key={item.href} href={item.href} onClick={(e) => go(e, () => setOpen(false))} className="flex items-baseline gap-4 font-display text-[2rem]">
            <span className="font-mono text-label text-white/50">0{i + 1}</span>
            {item.label}
          </a>
        ))}
        <a href={links.bot} target="_blank" rel="noopener noreferrer" className="mt-4 font-mono text-label uppercase underline underline-offset-4">
          Open the Telegram bot
        </a>
      </div>
    </header>
  );
}

/** UTC clock and the time to the next 00:00 UTC reset, ticking once a second. */
function useUtc() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const two = (n: number) => String(n).padStart(2, '0');
  const t = `${two(now.getUTCHours())}:${two(now.getUTCMinutes())}:${two(now.getUTCSeconds())}`;
  const left = 86400 - (now.getUTCHours() * 3600 + now.getUTCMinutes() * 60 + now.getUTCSeconds());
  const r = `${two(Math.floor(left / 3600))}:${two(Math.floor((left % 3600) / 60))}:${two(left % 60)}`;
  return {t, r};
}

export function Hero() {
  const {t, r} = useUtc();
  return (
    <section id="top" aria-labelledby="hero-title" className="relative flex min-h-[100svh] flex-col px-4 pt-24 pb-6 sm:px-6 md:px-[5vw] md:pt-32 md:pb-8">
      <div className="grid flex-1 items-end gap-8 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:gap-[4vw]">
        <div className="enter">
          <Eyebrow>{hero.eyebrow}</Eyebrow>
          <h1 id="hero-title" className="mt-5 font-display text-hero text-stone">
            {hero.title[0]}
            <br />
            {hero.title[1]}
          </h1>
        </div>
        <figure className="enter m-0 [animation-delay:0.25s]">
          <img src="/img/card.png" alt="The Horoi card on the glasses: room today $3,499 of $3,499, a BTCUSDT long, its liquidation distance and the risk per trade." width={576} height={288} fetchPriority="high" className="pixels block h-auto w-full rounded-[6px] ring-1 ring-white/10" />
          <figcaption className="mt-3 font-mono text-[0.625rem] tracking-[0.12em] text-dim uppercase">{hero.caption}</figcaption>
        </figure>
      </div>

      {/* The boundary line, with the inscription of the Agora stone. */}
      <div className="relative -mx-4 mt-8 sm:-mx-6 md:-mx-[5vw] md:mt-12" aria-hidden="true">
        <p className="enter px-4 pb-2 font-mono text-[0.6875rem] tracking-[0.32em] text-phos sm:px-6 md:px-[5vw] md:text-[0.8125rem]">{hero.inscription}</p>
        <div className="enter-line h-px w-full bg-phos" />
      </div>

      <div className="mt-6 grid gap-6 md:mt-8 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] md:gap-[4vw]">
        <div className="enter [animation-delay:0.4s]">
          <p className="max-w-[36rem] text-lead text-stone/80">{hero.body}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Pill href={links.bot} primary>
              {hero.primary}
            </Pill>
            <Pill href={links.code}>{hero.secondary}</Pill>
          </div>
        </div>
        <div className="flex flex-col justify-between gap-4 font-mono text-label text-dim uppercase md:items-end md:text-right">
          <p className="normal-case tracking-[0.02em] text-[0.8125rem] text-dim">{hero.translation}</p>
          <dl className="flex gap-8">
            <div>
              <dt>UTC</dt>
              <dd className="tnum mt-1 text-stone">{t}</dd>
            </div>
            <div>
              <dt>Day resets in</dt>
              <dd className="tnum mt-1 text-stone">{r}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}

export function Rules() {
  const ref = useReveals<HTMLElement>();
  return (
    <section ref={ref} id="rules" aria-labelledby="rules-title" className="bg-ink px-4 py-24 sm:px-6 md:px-[5vw] md:py-36">
      <div data-reveal className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <Eyebrow>{rules.eyebrow}</Eyebrow>
          <h2 id="rules-title" className="mt-4 font-display text-display text-stone">
            {rules.heading}
          </h2>
        </div>
        <p className="font-mono text-label text-dim uppercase">{rules.note}</p>
      </div>
      <dl className="mt-14 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4">
        {rules.items.map((r, i) => (
          <div key={r.name} data-reveal style={{transitionDelay: `${i * 80}ms`}} className="border-t border-white/15 pt-6 pb-10">
            <dt className="font-mono text-label text-phos uppercase">{r.name}</dt>
            <dd className="m-0">
              <span className="tnum mt-4 block font-display text-[clamp(3.5rem,6vw,6rem)] leading-[0.95] whitespace-nowrap text-stone">{r.value}</span>
              <span className="mt-4 block max-w-[18rem] text-body text-stone/60">{r.body}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Fits() {
  const ref = useReveals<HTMLElement>();
  return (
    <section ref={ref} id="fits" aria-labelledby="fits-title" className="bg-ink px-4 pb-24 sm:px-6 md:px-[5vw] md:pb-36">
      <div data-reveal className="max-w-[52rem]">
        <Eyebrow>{fits.eyebrow}</Eyebrow>
        <h2 id="fits-title" className="mt-4 font-display text-display text-stone">
          {fits.heading}
        </h2>
        <p className="mt-6 max-w-[40rem] text-body text-stone/65">{fits.body}</p>
      </div>
      <div className="mt-14 grid gap-8 md:grid-cols-2 md:gap-6">
        {fits.shots.map((s, i) => (
          <figure key={s.src} data-reveal style={{transitionDelay: `${i * 120}ms`}} className="m-0">
            <img src={s.src} alt={s.alt} width={576} height={288} loading="lazy" className="pixels block h-auto w-full rounded-[6px] ring-1 ring-white/10" />
            <figcaption className="mt-3 flex gap-3 text-[0.875rem] text-stone/65">
              <span className="font-mono text-label text-phos">0{i + 1}</span>
              {s.caption}
            </figcaption>
          </figure>
        ))}
      </div>
      <ol className="mt-20 grid gap-x-8 sm:grid-cols-2 lg:grid-cols-4" aria-label="Every action takes four steps">
        {fits.steps.map((s, i) => (
          <li key={s.name} data-reveal style={{transitionDelay: `${i * 80}ms`}} className="relative border-t border-white/15 pt-6 pb-8">
            <span className="absolute -top-[5px] left-0 size-[9px] rounded-full bg-phos" aria-hidden="true" />
            <span className="font-mono text-label text-dim">STEP 0{i + 1}</span>
            <h3 className="mt-3 font-display text-[1.5rem] text-stone">{s.name}</h3>
            <p className="mt-2 max-w-[18rem] text-[0.9375rem] leading-relaxed text-stone/60">{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Telegram() {
  const ref = useReveals<HTMLElement>();
  return (
    <section ref={ref} id="telegram" aria-labelledby="tg-title" className="bg-ink px-4 py-24 sm:px-6 md:px-[5vw] md:py-36">
      <div className="grid gap-12 md:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] md:gap-[6vw]">
        <div data-reveal>
          <Eyebrow>{telegram.eyebrow}</Eyebrow>
          <h2 id="tg-title" className="mt-4 font-display text-display text-stone">
            {telegram.heading}
          </h2>
          <p className="mt-6 max-w-[34rem] text-body text-stone/65">{telegram.body}</p>
          <div className="mt-8">
            <Pill href={links.bot}>@Horoitradebot</Pill>
          </div>
        </div>
        <div className="grid content-start gap-3" aria-label="Example messages from the Horoi bot">
          <div data-reveal className="rounded-[18px] rounded-bl-[4px] bg-ink-2 p-4 ring-1 ring-white/10">
            <p className="font-medium text-stone">{telegram.alert[0]}</p>
            {telegram.alert.slice(1).map((l) => (
              <p key={l} className="tnum mt-1 text-[0.9375rem] text-stone/70">
                {l}
              </p>
            ))}
          </div>
          <div data-reveal style={{transitionDelay: '100ms'}} className="grid grid-cols-3 gap-2">
            {telegram.buttons.map((b) => (
              <span key={b} className="rounded-[10px] bg-white/[0.06] px-2 py-2.5 text-center text-[0.8125rem] text-stone ring-1 ring-white/10">
                {b}
              </span>
            ))}
          </div>
          <div data-reveal style={{transitionDelay: '200ms'}} className="mt-5 rounded-[18px] rounded-bl-[4px] bg-ink-2 p-4 ring-1 ring-white/10">
            <p className="font-medium text-stone">{telegram.report[0]}</p>
            {telegram.report.slice(1).map((l) => (
              <p key={l} className="tnum mt-1 text-[0.9375rem] text-stone/70">
                {l}
              </p>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function Safety() {
  const ref = useReveals<HTMLElement>();
  return (
    <section ref={ref} id="safety" aria-labelledby="safety-title" className="bg-ink px-4 pb-24 sm:px-6 md:px-[5vw] md:pb-36">
      <div data-reveal>
        <Eyebrow>{safety.eyebrow}</Eyebrow>
        <h2 id="safety-title" className="mt-4 font-display text-display text-stone">
          {safety.heading}
        </h2>
      </div>
      <dl className="mt-12 border-t border-white/15">
        {safety.items.map((s) => (
          <div key={s.k} data-reveal className="grid gap-1 border-b border-white/10 py-5 md:grid-cols-[14rem_1fr] md:gap-8">
            <dt className="font-mono text-label text-phos uppercase md:pt-1">{s.k}</dt>
            <dd className="m-0 text-body text-stone/75">{s.v}</dd>
          </div>
        ))}
      </dl>
      <a href={links.security} target="_blank" rel="noopener noreferrer" className="mt-8 inline-block font-mono text-label text-stone uppercase underline decoration-stone/30 underline-offset-4 hover:decoration-stone">
        {safety.more} →
      </a>
    </section>
  );
}

export function Closing() {
  const fit = useFitText<HTMLSpanElement>();
  return (
    <footer className="bg-ink px-4 pt-16 pb-8 sm:px-6 md:px-[5vw]">
      <div className="flex flex-wrap gap-3">
        <Pill href={links.bot} primary>
          {hero.primary}
        </Pill>
        <Pill href={links.code}>{hero.secondary}</Pill>
      </div>
      <div className="mt-14 overflow-hidden" aria-hidden="true">
        <span ref={fit} className="inline-block font-display leading-[0.8] whitespace-nowrap text-stone">
          {closing.wordmark}
        </span>
      </div>
      <div className="mt-3 h-px bg-phos" aria-hidden="true" />
      <div className="mt-6 flex flex-col gap-4 font-mono text-label text-dim uppercase md:flex-row md:items-start md:justify-between">
        <p className="max-w-[44rem] leading-relaxed normal-case tracking-[0.02em] text-[0.8125rem]">{closing.line}</p>
        <nav aria-label="Links" className="flex gap-6">
          <a href={links.code} target="_blank" rel="noopener noreferrer" className="hover:text-stone">
            GitHub
          </a>
          <a href={links.bot} target="_blank" rel="noopener noreferrer" className="hover:text-stone">
            Telegram
          </a>
          <a href={links.licence} target="_blank" rel="noopener noreferrer" className="hover:text-stone">
            MIT licence
          </a>
        </nav>
      </div>
    </footer>
  );
}
