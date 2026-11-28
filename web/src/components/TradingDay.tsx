import {useEffect, useRef, useState} from 'react';
import {day} from '../content';
import {clamp, easeOutCubic, pinProgress, range} from '../lib/math';
import {onFrame} from '../lib/scroll';

/**
 * One trading day, drawn as you scroll. The section pins while the equity
 * line inks itself from 06:00 to 18:00 UTC in five legs; the card beside it
 * is the G2 card rebuilt from the same numbers, so its room bar drains as the
 * line falls toward the daily loss limit. The line is revealed by a clip that
 * follows the rider, so it needs no dash arithmetic and stays crisp at any
 * aspect ratio (the chart stretches to fill the stage).
 */

const SECTION_VH = 480;
const WINDOW = [0.05, 0.93] as const;

const START = day.start;
const LIMIT = START - Math.round((START * day.limitPct) / 100); // 66,489
const ROOM = START - LIMIT; // 3,499
const TOP = 70300;
const BOTTOM = 66100;
const H0 = 6;
const H1 = 18;
const CUT_AT = 14.4;

// Anchors (UTC hour, equity). Leg i runs from anchor i to anchor i+1 and
// ends at beat i's moment.
const ANCHORS: [number, number][] = [
  [6, START],
  [8 + 10 / 60, START],
  [11 + 40 / 60, 67664],
  [13 + 5 / 60, 67250],
  [14 + 20 / 60, LIMIT],
  [18, 66700],
];
const NOISE = [0, 170, 120, 110, 70];

export const xPct = (h: number) => 2 + ((h - H0) / (H1 - H0)) * 96;
export const yPct = (e: number) => 6 + ((TOP - e) / (TOP - BOTTOM)) * 88;

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A price-like line between each pair of anchors: a detrended random walk. */
function buildSeries() {
  const rand = rng(29);
  const pts: [number, number][] = [];
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    const [ha, ea] = ANCHORS[i];
    const [hb, eb] = ANCHORS[i + 1];
    const n = Math.max(8, Math.round((hb - ha) * 28));
    const walk = [0];
    for (let j = 1; j <= n; j++) walk.push(walk[j - 1] + (rand() - 0.5));
    const end = walk[n];
    const detr = walk.map((w, j) => w - (j / n) * end);
    const peak = Math.max(...detr.map(Math.abs)) || 1;
    for (let j = i === 0 ? 0 : 1; j <= n; j++) {
      const t = j / n;
      let e = ea + (eb - ea) * t + (detr[j] / peak) * NOISE[i];
      if (i >= 3) e = Math.max(LIMIT, e); // the cut position never re-breaches here
      pts.push([ha + (hb - ha) * t, e]);
    }
  }
  return pts;
}

const SERIES = buildSeries();

function equityAt(h: number) {
  if (h <= SERIES[0][0]) return SERIES[0][1];
  for (let i = 1; i < SERIES.length; i++) {
    const [hb, eb] = SERIES[i];
    if (h <= hb) {
      const [ha, ea] = SERIES[i - 1];
      return ea + ((eb - ea) * (h - ha)) / (hb - ha);
    }
  }
  return SERIES[SERIES.length - 1][1];
}

const LINE = SERIES.map(([h, e]) => `${xPct(h).toFixed(3)},${yPct(e).toFixed(3)}`).join(' ');
const AREA = `${xPct(H0)},${yPct(LIMIT)} ${LINE} ${xPct(H1)},${yPct(LIMIT)}`;

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const px = (n: number) => Math.round(n).toLocaleString('en-US');
const clock = (h: number) => {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

const CUT_EQ = equityAt(CUT_AT);
const CUT_MARK = day.entry + (CUT_EQ - START);

/** What the glasses card shows at hour `h` with equity `e`. */
function lensAt(h: number, e: number) {
  const room = clamp(ROOM - (START - e), 0, ROOM);
  if (h < ANCHORS[1][0]) return {room, lines: ['No open position', 'BTCUSDT mark 96,840', 'Bybit Demo · USDT equity', 'Rules 5% · 10% · 3% · 10 min']};
  const size = h >= CUT_AT ? 0.5 : 1;
  const mark = h >= CUT_AT ? CUT_MARK + (e - CUT_EQ) / 0.5 : day.entry + (e - START);
  const liq = h >= CUT_AT ? 79410 : day.liq;
  const pnl = (mark - day.entry) * size;
  const away = ((mark - liq) / mark) * 100;
  return {
    room,
    lines: [
      `BTCUSDT LONG ${size.toFixed(3)} @ ${px(day.entry)}`,
      `Mark ${px(mark)}   PnL ${pnl < 0 ? '−' : '+'}${usd(Math.abs(pnl))}`,
      `Liq ${px(liq)} · ${away.toFixed(1)}% away`,
      'SL not set',
    ],
  };
}

export function TradingDay() {
  const rootRef = useRef<HTMLElement>(null);
  const clipRef = useRef<SVGRectElement>(null);
  const riderRef = useRef<HTMLDivElement>(null);
  const gapRef = useRef<HTMLDivElement>(null);
  const gapLabelRef = useRef<HTMLSpanElement>(null);
  const limitRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const roomRef = useRef<HTMLSpanElement>(null);
  const lensRoomRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const lineRefs = useRef<HTMLSpanElement[]>([]);
  const [beat, setBeat] = useState(0);

  useEffect(() => {
    let lastP = -1;
    let current = 0;
    return onFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const {p, rect, vh} = pinProgress(root);
      if (rect.bottom < 0 || rect.top > vh) return;
      if (Math.abs(p - lastP) < 0.00005) return;
      lastP = p;

      const legs = ANCHORS.length - 1;
      const u = range(p, ...WINDOW) * legs;
      const s = clamp(Math.floor(u), 0, legs - 1);
      const k = easeOutCubic(clamp(u - s));
      const h = ANCHORS[s][0] + (ANCHORS[s + 1][0] - ANCHORS[s][0]) * k;
      const e = equityAt(h);
      // The words arrive with the line: beat i+1 shows once leg i is mostly drawn.
      const nb = u >= legs ? legs : s + (k > 0.92 ? 1 : 0);
      if (nb !== current) {
        current = nb;
        setBeat(nb);
      }

      const x = xPct(h);
      const y = yPct(e);
      clipRef.current!.setAttribute('width', String(x));
      riderRef.current!.style.left = `${x}%`;
      riderRef.current!.style.top = `${y}%`;
      const gap = gapRef.current!;
      gap.style.left = `${x}%`;
      gap.style.top = `${y}%`;
      gap.style.height = `${Math.max(0, yPct(LIMIT) - y)}%`;

      const view = lensAt(h, e);
      const atLimit = view.room < 15;
      gapLabelRef.current!.textContent = atLimit ? 'At the limit' : `Room ${usd(view.room)}`;
      limitRef.current!.dataset.hit = String(atLimit);
      clockRef.current!.textContent = clock(h);
      roomRef.current!.textContent = usd(view.room);
      lensRoomRef.current!.textContent = `${usd(view.room)} / ${usd(ROOM)}`;
      barRef.current!.style.transform = `scaleX(${view.room / ROOM})`;
      view.lines.forEach((t, i) => {
        if (lineRefs.current[i].textContent !== t) lineRefs.current[i].textContent = t;
      });
    });
  }, []);

  const b = day.beats[beat];

  return (
    <section ref={rootRef} id="day" aria-labelledby="day-title" className="relative bg-ink" style={{height: `${SECTION_VH}svh`}}>
      <div className="sticky top-0 flex h-screen-s flex-col overflow-hidden px-4 pt-[4.5rem] pb-5 sm:px-6 md:px-[5vw] md:pt-24 md:pb-8">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-label text-phos uppercase">{day.eyebrow}</p>
            <h2 id="day-title" className="mt-2 font-display text-[clamp(1.6rem,4vw,3.5rem)] leading-none text-stone md:mt-3">
              {day.heading}
            </h2>
          </div>
          <dl className="flex shrink-0 gap-5 text-right font-mono text-label uppercase md:gap-10" aria-hidden="true">
            <div>
              <dt className="text-dim">UTC</dt>
              <dd ref={clockRef} className="tnum mt-1 text-[0.8125rem] text-stone md:text-[1.125rem]">
                06:00
              </dd>
            </div>
            <div>
              <dt className="text-dim">Room today</dt>
              <dd ref={roomRef} className="tnum mt-1 text-[0.8125rem] text-phos md:text-[1.125rem]">
                {usd(ROOM)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="mt-3 grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] gap-4 md:mt-8 md:grid-cols-[minmax(0,1fr)_minmax(19rem,30vw)] md:grid-rows-1 md:gap-[4vw]">
          {/* The chart. */}
          <div className="relative min-h-[9rem]" role="img" aria-label={`Equity through one trading day: it falls from ${usd(START)} to the daily loss limit at ${usd(LIMIT)} by 14:20, a cut halves the position, and the day closes inside the limit.`}>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
              <defs>
                <clipPath id="drawn">
                  <rect ref={clipRef} x="0" y="-10" width="0" height="120" />
                </clipPath>
              </defs>
              {[9, 12, 15].map((h) => (
                <line key={h} x1={xPct(h)} x2={xPct(h)} y1="2" y2="98" stroke="#fff" strokeOpacity="0.05" vectorEffect="non-scaling-stroke" />
              ))}
              <line x1="0" x2="100" y1={yPct(START)} y2={yPct(START)} stroke="#e6e3da" strokeOpacity="0.22" strokeDasharray="2 5" vectorEffect="non-scaling-stroke" />
              <polyline points={LINE} fill="none" stroke="#fff" strokeOpacity="0.07" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              <g clipPath="url(#drawn)">
                <polygon points={AREA} fill="#36f26a" fillOpacity="0.07" />
                <polyline points={LINE} fill="none" stroke="#e6e3da" strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              </g>
            </svg>

            {/* The limit: the boundary stone. */}
            <div ref={limitRef} data-hit="false" className="group absolute inset-x-0 h-0" style={{top: `${yPct(LIMIT)}%`}} aria-hidden="true">
              <div className="h-px w-full bg-phos/60 transition-[height,background-color] duration-300 group-data-[hit=true]:h-[3px] group-data-[hit=true]:bg-phos" />
              <span className="absolute top-2 left-0 font-mono text-[0.625rem] tracking-[0.14em] text-phos uppercase md:text-label">
                Daily loss limit · {usd(LIMIT)}
              </span>
            </div>
            <span className="absolute left-0 -translate-y-[130%] font-mono text-[0.625rem] tracking-[0.14em] text-dim uppercase md:text-label" style={{top: `${yPct(START)}%`}} aria-hidden="true">
              Start of day · {usd(START)}
            </span>

            {/* Room left, measured from the rider down to the limit. */}
            <div ref={gapRef} className="pointer-events-none absolute w-px bg-phos/50" style={{left: '2%', top: `${yPct(START)}%`}} aria-hidden="true">
              <span ref={gapLabelRef} className="tnum absolute top-1/2 left-2 -translate-y-1/2 font-mono text-[0.625rem] whitespace-nowrap text-phos md:text-[0.75rem]">
                Room {usd(ROOM)}
              </span>
            </div>
            <div ref={riderRef} className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2" style={{left: '2%', top: `${yPct(START)}%`}} aria-hidden="true">
              <span className="absolute -inset-2.5 rounded-full bg-stone/15" />
              <span className="relative block size-2 rounded-full bg-stone" />
            </div>

            <div className="absolute inset-x-0 -bottom-1 flex justify-between font-mono text-[0.625rem] tracking-[0.1em] text-dim/70 max-md:hidden" aria-hidden="true">
              {['06:00', '09:00', '12:00', '15:00', '18:00'].map((t) => (
                <span key={t}>{t}</span>
              ))}
            </div>
          </div>

          {/* The card on the glasses, and what is happening. */}
          <div className="grid content-start gap-3 md:gap-7">
            <figure className="m-0 [container-type:inline-size]">
              <div className="lens relative aspect-[2/1] overflow-hidden rounded-[6px] p-[3.2cqw] text-[3.3cqw] leading-[1.38] ring-1 ring-white/10" aria-hidden="true">
                <div className="flex justify-between">
                  <span>
                    ROOM TODAY <span ref={lensRoomRef} className="tnum">{`${usd(ROOM)} / ${usd(ROOM)}`}</span>
                  </span>
                  <span>● LIVE 1s</span>
                </div>
                <div className="mt-[1.2cqw] mb-[1.6cqw] h-[2.4cqw] border border-[#00ff00] p-[0.4cqw]">
                  <span ref={barRef} className="block h-full origin-left bg-[#00ff00]" />
                </div>
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    ref={(el) => {
                      if (el) lineRefs.current[i] = el;
                    }}
                    className="tnum block whitespace-nowrap"
                  >
                    {lensAt(6, START).lines[i]}
                  </span>
                ))}
                <span key={beat} className="absolute inset-x-[3.2cqw] bottom-[3cqw] block animate-[beat-in_0.4s_cubic-bezier(0.2,0.7,0.1,1)] truncate border-t border-[#00ff00]/50 pt-[1.2cqw]">
                  {b.lens}
                </span>
              </div>
              <figcaption className="mt-2 font-mono text-[0.625rem] tracking-[0.1em] text-dim uppercase max-md:hidden">The G2 card, rebuilt from the same numbers</figcaption>
            </figure>

            <div key={beat} className="animate-[beat-in_0.6s_cubic-bezier(0.2,0.7,0.1,1)]" aria-live="polite">
              <p className="font-mono text-label text-phos uppercase">
                {b.time} UTC
              </p>
              <h3 className="mt-1.5 font-display text-[1.1875rem] leading-tight text-stone md:mt-2 md:text-[1.875rem]">{b.title}</h3>
              <p className="mt-1.5 max-w-[30rem] text-[0.8125rem] leading-relaxed text-stone/65 md:mt-2 md:text-body">{b.body}</p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex gap-1.5 md:mt-6" aria-hidden="true">
          {day.beats.map((_, i) => (
            <span key={i} className={`h-[3px] flex-1 rounded-full transition-colors duration-500 ${i <= beat ? 'bg-phos' : 'bg-white/10'}`} />
          ))}
        </div>
      </div>
    </section>
  );
}
