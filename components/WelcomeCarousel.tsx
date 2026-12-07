import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { DealProLogo } from './DealProLogo';
import { useTranslation } from '../contexts/LanguageContext';

/**
 * Welcome carousel: three slides shown ONCE, the first time a merchant reaches the app after
 * finishing signup (onboarding arms it with markWelcomePending; MerchantStack shows it).
 * Merchants who signed up before this existed never see it: nothing armed it for them.
 * Illustrations are inline SVG (crisp on every screen, themeable, no image downloads).
 */

const PENDING_KEY = (id: string) => `dealfynd_welcome_pending_${id}`;
const SEEN_KEY = (id: string) => `dealfynd_welcome_seen_${id}`;

/** Called when signup finishes (the Congrats step). */
export const markWelcomePending = (userId: string) => {
  try {
    if (localStorage.getItem(SEEN_KEY(userId)) !== 'true') localStorage.setItem(PENDING_KEY(userId), 'true');
  } catch { /* storage unavailable: no carousel, nothing breaks */ }
};

export const isWelcomePending = (userId: string) => {
  try {
    return localStorage.getItem(PENDING_KEY(userId)) === 'true' && localStorage.getItem(SEEN_KEY(userId)) !== 'true';
  } catch { return false; }
};

const markWelcomeSeen = (userId: string) => {
  try {
    localStorage.setItem(SEEN_KEY(userId), 'true');
    localStorage.removeItem(PENDING_KEY(userId));
  } catch { /* ignore */ }
};

/** Android hardware back: App's backButton listener calls this first while the carousel is open. */
export const welcomeBack: { handler: (() => void) | null } = { handler: null };

/* ── Brand palette (purple + DealFynd yellow + rose) ─────────────────────── */
const C = {
  violet: '#7C3AED', violetLight: '#A78BFA', violetDeep: '#5B21B6', ink: '#1E1B4B',
  yellow: '#FACC15', yellowSoft: '#FEF08A', amber: '#F59E0B', rose: '#F43F5E',
  green: '#22C55E', greenDeep: '#16A34A', white: '#FFFFFF',
};

/* ── Small SVG building blocks ───────────────────────────────────────────── */
const Star: React.FC<{ x: number; y: number; s: number; color?: string; delay?: number }> = ({ x, y, s, color = C.yellow, delay = 0 }) => (
  <path
    className="wc-twinkle"
    style={{ animationDelay: `${delay}ms`, transformOrigin: `${x}px ${y}px`, transformBox: 'view-box' }}
    d={`M${x} ${y - s}Q${x} ${y} ${x + s} ${y}Q${x} ${y} ${x} ${y + s}Q${x} ${y} ${x - s} ${y}Q${x} ${y} ${x} ${y - s}Z`}
    fill={color}
  />
);

/** Scalloped shop awning: n stripes of width w, alternating colours. */
const Awning: React.FC<{ x: number; y: number; n: number; w: number; h: number; colors: [string, string] }> = ({ x, y, n, w, h, colors }) => (
  <g>
    {Array.from({ length: n }).map((_, i) => (
      <path key={i} d={`M${x + i * w} ${y}h${w}v${h}a${w / 2} ${w / 2} 0 0 1 -${w} 0z`} fill={colors[i % 2]} />
    ))}
  </g>
);

/** Tiny storefront centred on (0,0), about 36×32 units before scaling. */
const MiniStore: React.FC<{ cx: number; cy: number; s: number; awning: string; body?: string; roof?: string }> = ({ cx, cy, s, awning, body = '#FDE7C7', roof = '#94A3B8' }) => (
  <g transform={`translate(${cx} ${cy}) scale(${s})`}>
    <rect x={-16} y={-13} width={32} height={4} rx={1.5} fill={roof} />
    <rect x={-14} y={-9} width={28} height={23} rx={1.5} fill={body} />
    <Awning x={-16} y={-9.5} n={4} w={8} h={5} colors={[awning, C.white]} />
    <rect x={-11.5} y={3} width={7} height={6} rx={1} fill="#93C5FD" />
    <rect x={4.5} y={3} width={7} height={6} rx={1} fill="#93C5FD" />
    <rect x={-3.5} y={2} width={7} height={12} rx={1} fill="#B45309" />
  </g>
);

/* ── Slide 1: the storefront ─────────────────────────────────────────────── */
const StorefrontScene: React.FC<{ dark: boolean }> = ({ dark }) => (
  <svg viewBox="0 0 360 220" className="h-full w-full" aria-hidden="true">
    <defs>
      <linearGradient id="wc1-body" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#8B5CF6" />
        <stop offset="1" stopColor="#6D28D9" />
      </linearGradient>
      <linearGradient id="wc1-win" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#FFF9DB" />
        <stop offset="1" stopColor="#FDE68A" />
      </linearGradient>
      <radialGradient id="wc1-glow">
        <stop offset="0" stopColor={C.yellow} stopOpacity={dark ? 0.35 : 0.5} />
        <stop offset="1" stopColor={C.yellow} stopOpacity="0" />
      </radialGradient>
    </defs>

    <circle className="wc-breathe" cx="180" cy="122" r="118" fill="url(#wc1-glow)" style={{ transformOrigin: '180px 122px', transformBox: 'view-box' }} />
    <ellipse cx="180" cy="204" rx="150" ry="9" fill={C.violetDeep} opacity={dark ? 0.45 : 0.16} />

    {/* Building */}
    <rect x="92" y="54" width="176" height="16" rx="5" fill={C.violetDeep} />
    <rect x="100" y="58.5" width="160" height="3" rx="1.5" fill={C.violetLight} opacity="0.55" />
    <rect x="98" y="70" width="164" height="132" rx="4" fill="url(#wc1-body)" />
    <Awning x={92} y={68} n={8} w={22} h={18} colors={[C.rose, C.white]} />

    {/* Windows with stocked shelves */}
    {[108, 210].map((wx) => (
      <g key={wx}>
        <rect x={wx} y="112" width="42" height="56" rx="3" fill="url(#wc1-win)" />
        <rect x={wx} y="137" width="42" height="2" fill="#D97706" opacity="0.5" />
        <rect x={wx} y="157" width="42" height="2" fill="#D97706" opacity="0.5" />
        <rect x={wx + 5} y="125" width="7" height="12" rx="1.5" fill={C.rose} opacity="0.85" />
        <rect x={wx + 15} y="128" width="9" height="9" rx="1.5" fill={C.violet} opacity="0.75" />
        <rect x={wx + 28} y="123" width="8" height="14" rx="1.5" fill={C.amber} />
        <rect x={wx + 6} y="147" width="10" height="10" rx="1.5" fill={C.amber} />
        <rect x={wx + 20} y="144" width="7" height="13" rx="1.5" fill={C.green} opacity="0.8" />
        <rect x={wx + 30} y="148" width="7" height="9" rx="1.5" fill={C.rose} opacity="0.7" />
        <rect x={wx - 3} y="167" width="48" height="4" rx="2" fill={C.violetDeep} />
      </g>
    ))}

    {/* Door */}
    <rect x="159" y="108" width="42" height="94" rx="3" fill="#FFF7DA" />
    <rect x="163" y="112" width="16" height="86" rx="2" fill="url(#wc1-win)" />
    <rect x="181" y="112" width="16" height="86" rx="2" fill="url(#wc1-win)" />
    <rect x="175.5" y="146" width="2" height="16" rx="1" fill={C.violetDeep} />
    <rect x="182.5" y="146" width="2" height="16" rx="1" fill={C.violetDeep} />

    {/* Plants */}
    {[104, 236].map((px) => (
      <g key={px}>
        <ellipse cx={px + 10} cy="176" rx="5" ry="11" fill={C.greenDeep} transform={`rotate(-28 ${px + 10} 184)`} />
        <ellipse cx={px + 10} cy="174" rx="5" ry="12" fill={C.green} />
        <ellipse cx={px + 10} cy="176" rx="5" ry="11" fill={C.greenDeep} transform={`rotate(28 ${px + 10} 184)`} />
        <path d={`M${px} 184h20l-3 18h-14z`} fill="#EA580C" />
        <rect x={px - 1} y="182" width="22" height="4" rx="2" fill="#C2410C" />
      </g>
    ))}

    {/* A-frame board with a cart */}
    <g>
      <path d="M38 202l12-62h4l-10 62z" fill="#B45309" />
      <path d="M86 202l-12-62h-4l10 62z" fill="#B45309" />
      <rect x="42" y="134" width="40" height="50" rx="4" fill="#D97706" />
      <rect x="45.5" y="137.5" width="33" height="43" rx="2.5" fill={C.ink} />
      <path d="M52 152h4l4 12h13l3-9H58" fill="none" stroke={C.white} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="62" cy="169" r="2" fill={C.white} />
      <circle cx="71" cy="169" r="2" fill={C.white} />
    </g>

    {/* Swinging % tag */}
    <g className="wc-swing" style={{ transformOrigin: '268px 60px', transformBox: 'view-box' }}>
      <path d="M268 60Q282 70 292 96" fill="none" stroke={C.amber} strokeWidth="2.5" strokeLinecap="round" />
      <g transform="rotate(-16 292 120)">
        <path d="M292 92l20 18v36a7 7 0 0 1-7 7h-26a7 7 0 0 1-7-7v-36z" fill={C.rose} />
        <circle cx="292" cy="108" r="4" fill={C.white} />
        <text x="292" y="141" textAnchor="middle" fontSize="27" fontWeight="900" fill={C.white} fontFamily="Inter, system-ui, sans-serif">%</text>
      </g>
    </g>

    <Star x={72} y={52} s={9} delay={0} />
    <Star x={306} y={44} s={7} delay={600} />
    <Star x={318} y={182} s={6} color={C.violetLight} delay={1100} />
    <Star x={28} y={104} s={5} color={C.rose} delay={300} />
  </svg>
);

/* ── Slide 2: walk-in customers scan the store QR and get DealFynd (consumer acquisition) ── */
const QR_N = 11;
const qrOn = (i: number, j: number) => {
  const inFinder = (a: number, b: number) => a < 4 && b < 4;
  if (inFinder(i, j) || inFinder(QR_N - 1 - i, j) || inFinder(i, QR_N - 1 - j)) return false;
  return ((i * 7 + j * 13 + i * j * 3) % 5) < 2;
};
const Finder: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <g>
    <rect x={x} y={y} width="22" height="22" rx="3" fill={C.ink} />
    <rect x={x + 3.5} y={y + 3.5} width="15" height="15" rx="2" fill={C.white} />
    <rect x={x + 7} y={y + 7} width="8" height="8" rx="1.5" fill={C.ink} />
  </g>
);

const ScanScene: React.FC<{ dark: boolean }> = ({ dark }) => {
  const qx = 238, qy = 82, cell = 6;
  return (
    <svg viewBox="0 0 360 220" className="h-full w-full" aria-hidden="true">
      <defs>
        <linearGradient id="wc2-screen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#5B21B6" />
        </linearGradient>
        <linearGradient id="wc2-counter" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FCD34D" />
          <stop offset="1" stopColor="#F59E0B" />
        </linearGradient>
        <radialGradient id="wc2-glow">
          <stop offset="0" stopColor={C.violet} stopOpacity={dark ? 0.45 : 0.22} />
          <stop offset="1" stopColor={C.violet} stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle className="wc-breathe" cx="180" cy="110" r="120" fill="url(#wc2-glow)" style={{ transformOrigin: '180px 110px', transformBox: 'view-box' }} />

      {/* Counter */}
      <rect x="18" y="174" width="324" height="40" rx="10" fill="url(#wc2-counter)" />
      <rect x="12" y="169" width="336" height="9" rx="4.5" fill="#FDE68A" />

      {/* QR standee */}
      <rect x="230" y="164" width="84" height="9" rx="3" fill={dark ? '#CBD5E1' : '#E2E8F0'} />
      <rect x="224" y="50" width="96" height="118" rx="11" fill={C.white} stroke="#DDD6FE" strokeWidth="2" />
      <path d="M224 61a11 11 0 0 1 11-11h74a11 11 0 0 1 11 11v13h-96z" fill={C.yellow} />
      <path d="M266 55h12l1.5 13h-15z" fill={C.violet} />
      <path d="M268.5 55a3.5 3.5 0 0 1 7 0" fill="none" stroke={C.violet} strokeWidth="1.6" />
      {Array.from({ length: QR_N }).map((_, i) =>
        Array.from({ length: QR_N }).map((__, j) =>
          qrOn(i, j) ? <rect key={`${i}-${j}`} x={qx + j * cell} y={qy + i * cell} width={cell - 0.8} height={cell - 0.8} rx="0.8" fill={C.ink} /> : null
        )
      )}
      <Finder x={qx} y={qy} />
      <Finder x={qx + (QR_N * cell) - 22} y={qy} />
      <Finder x={qx} y={qy + (QR_N * cell) - 22} />
      {[[qx - 6, qy - 6, 1, 1], [qx + 72, qy - 6, -1, 1], [qx - 6, qy + 72, 1, -1], [qx + 72, qy + 72, -1, -1]].map(([x, y, sx, sy], k) => (
        <path key={k} d={`M${x} ${y + 10 * sy}V${y}H${x + 10 * sx}`} fill="none" stroke={C.violet} strokeWidth="3" strokeLinecap="round" />
      ))}

      {/* "Scan to get the app" tab under the store QR */}
      <rect x="250" y="153" width="44" height="11" rx="5.5" fill={C.violet} />
      <path d="M262 155.5v5M259.5 158.5l2.5 2.5 2.5-2.5" fill="none" stroke={C.white} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="268" y="157" width="20" height="3" rx="1.5" fill={C.white} opacity="0.85" />

      {/* Scan beam: the store QR sends the app to the customer's phone */}
      <path className="wc-dash" d="M170 104C192 96 206 100 226 108" fill="none" stroke={C.violetLight} strokeWidth="2.5" strokeDasharray="3 7" strokeLinecap="round" />

      {/* Phone */}
      <g className="wc-float">
        <g transform="rotate(-8 112 118)">
          <rect x="62" y="32" width="100" height="174" rx="18" fill={C.ink} />
          <rect x="68" y="42" width="88" height="156" rx="12" fill="url(#wc2-screen)" />
          <rect x="98" y="46" width="28" height="5" rx="2.5" fill={C.ink} />
          {/* The customer's DealFynd app, freshly installed from the store QR: your offers, on their phone */}
          <rect x="76" y="55" width="11" height="11" rx="3" fill={C.yellow} />
          <path d="M79 59h5l-.5 5h-4z" fill={C.ink} />
          <rect x="91" y="58" width="34" height="5" rx="2.5" fill={C.white} opacity="0.7" />
          <circle cx="146" cy="60.5" r="3.5" fill={C.white} opacity="0.5" />
          {[
            { y: 74, thumb: C.amber, chip: '20%', mine: true },
            { y: 107, thumb: C.rose, chip: '1+1', mine: false },
            { y: 140, thumb: C.green, chip: '50%', mine: false },
          ].map((d, k) => (
            <g key={k} className="wc-in" style={{ animationDelay: `${250 + k * 180}ms`, transformOrigin: `112px ${d.y + 14}px`, transformBox: 'view-box' }}>
              <rect x="74" y={d.y} width="76" height="28" rx="6" fill={C.white} stroke={d.mine ? C.yellow : 'none'} strokeWidth="2.2" />
              <rect x="78" y={d.y + 4} width="20" height="20" rx="4" fill={d.thumb} />
              <path d={`M82 ${d.y + 12}h12v9h-12z`} fill={C.white} opacity="0.85" />
              <path d={`M81 ${d.y + 12}h14l-2-4h-10z`} fill={C.white} />
              <rect x="102" y={d.y + 7} width="30" height="4" rx="2" fill={C.ink} opacity="0.75" />
              <rect x="102" y={d.y + 16} width="18" height="3.5" rx="1.75" fill="#CBD5E1" />
              <rect x="124" y={d.y + 13} width="22" height="11" rx="5.5" fill={C.rose} />
              <text x="135" y={d.y + 21} textAnchor="middle" fontSize="7" fontWeight="900" fill={C.white} fontFamily="Inter, system-ui, sans-serif">{d.chip}</text>
            </g>
          ))}
          {/* Installed */}
          <g className="wc-pop-once" style={{ transformOrigin: '112px 184px', transformBox: 'view-box', animationDelay: '900ms' }}>
            <circle cx="112" cy="184" r="10" fill={C.green} />
            <path d="M112 178.5v8M108 183l4 4 4-4" fill="none" stroke={C.white} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
      </g>

      {/* "New offer nearby" notification: they hear about your deals without walking in */}
      <g className="wc-float-slow">
        <g className="wc-pop-once" style={{ transformOrigin: '196px 28px', transformBox: 'view-box', animationDelay: '1300ms' }}>
          <rect x="146" y="12" width="104" height="32" rx="16" fill={C.white} stroke="#EDE9FE" strokeWidth="1.5" style={{ filter: 'drop-shadow(0 6px 10px rgba(76,29,149,.18))' }} />
          <circle cx="163" cy="28" r="10" fill={C.violet} />
          <path d="M159 31.5h8l-1.2-1.6v-3.4a2.8 2.8 0 0 0-5.6 0v3.4z M161.8 32.8a1.2 1.2 0 0 0 2.4 0" fill={C.white} />
          <circle cx="169.5" cy="21" r="3" fill={C.rose} stroke={C.white} strokeWidth="1.2" />
          <rect x="179" y="21" width="40" height="4.5" rx="2.25" fill={C.ink} opacity="0.75" />
          <rect x="179" y="30" width="28" height="4" rx="2" fill="#CBD5E1" />
          <rect x="224" y="21" width="18" height="13" rx="6.5" fill={C.rose} />
          <text x="233" y="30.5" textAnchor="middle" fontSize="8" fontWeight="900" fill={C.white} fontFamily="Inter, system-ui, sans-serif">%</text>
        </g>
      </g>

      <Star x={40} y={60} s={8} delay={200} />
      <Star x={334} y={34} s={6} color={C.violetLight} delay={900} />
      <Star x={200} y={150} s={5} delay={1400} />
    </svg>
  );
};

/* ── Slide 3: referral network ───────────────────────────────────────────── */
const SATS: Array<{ x: number; y: number; awning: string }> = [
  { x: 56, y: 72, awning: C.green },
  { x: 180, y: 30, awning: '#3B82F6' },
  { x: 304, y: 72, awning: '#F97316' },
  { x: 290, y: 168, awning: '#EC4899' },
  { x: 70, y: 168, awning: C.rose },
];

const ReferScene: React.FC<{ dark: boolean }> = ({ dark }) => (
  <svg viewBox="0 0 360 220" className="h-full w-full" aria-hidden="true">
    <defs>
      <radialGradient id="wc3-glow">
        <stop offset="0" stopColor={C.yellow} stopOpacity={dark ? 0.4 : 0.55} />
        <stop offset="1" stopColor={C.yellow} stopOpacity="0" />
      </radialGradient>
      <linearGradient id="wc3-hub" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#8B5CF6" />
        <stop offset="1" stopColor="#5B21B6" />
      </linearGradient>
    </defs>

    <circle className="wc-breathe" cx="180" cy="112" r="96" fill="url(#wc3-glow)" style={{ transformOrigin: '180px 112px', transformBox: 'view-box' }} />

    {SATS.map((s, i) => (
      <path key={`l${i}`} className="wc-flow" d={`M${s.x} ${s.y}L180 112`} stroke={C.violet} strokeOpacity={dark ? 0.8 : 0.55} strokeWidth="2.2" strokeDasharray="1 7" strokeLinecap="round" />
    ))}

    {/* Hub: your store */}
    <circle className="wc-ring" cx="180" cy="112" r="50" fill="none" stroke={C.violet} strokeWidth="2" style={{ transformOrigin: '180px 112px', transformBox: 'view-box' }} />
    <circle cx="180" cy="112" r="46" fill="url(#wc3-hub)" />
    <MiniStore cx={180} cy={110} s={1.45} awning={C.yellow} body="#EDE9FE" roof={C.ink} />

    {/* 1 month free pill */}
    <g className="wc-pop-once" style={{ transformOrigin: '180px 166px', transformBox: 'view-box', animationDelay: '1500ms' }}>
      <rect x="128" y="154" width="104" height="25" rx="12.5" fill={C.yellow} stroke={C.white} strokeWidth="2.5" />
      <text x="180" y="171" textAnchor="middle" fontSize="11" fontWeight="900" fill={C.ink} letterSpacing="0.4" fontFamily="Inter, system-ui, sans-serif">+1 MONTH FREE</text>
    </g>

    {/* The five referred merchants, joining one by one */}
    {SATS.map((s, i) => (
      <g key={`s${i}`} className="wc-in" style={{ animationDelay: `${150 + i * 220}ms`, transformOrigin: `${s.x}px ${s.y}px`, transformBox: 'view-box' }}>
        <circle cx={s.x} cy={s.y + 2} r="27" fill={C.violetDeep} opacity={dark ? 0.5 : 0.14} />
        <circle cx={s.x} cy={s.y} r="26" fill={dark ? '#1E1B4B' : C.white} stroke={dark ? '#4C1D95' : '#EDE9FE'} strokeWidth="2" />
        <MiniStore cx={s.x} cy={s.y + 1} s={0.95} awning={s.awning} />
        <circle cx={s.x + 19} cy={s.y - 18} r="8" fill={C.green} stroke={dark ? '#1E1B4B' : C.white} strokeWidth="2" />
        <path d={`M${s.x + 15.5} ${s.y - 18}l2.5 2.5 4.5-5`} fill="none" stroke={C.white} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    ))}

    <Star x={120} y={36} s={7} delay={400} />
    <Star x={244} y={206} s={6} color={C.violetLight} delay={1000} />
    <Star x={336} y={124} s={5} color={C.rose} delay={200} />
    <Star x={22} y={124} s={6} delay={1300} />
  </svg>
);

/* ── Carousel ────────────────────────────────────────────────────────────── */
type Highlight = 'pill' | 'marker';
interface Slide {
  key: string;
  Scene: React.FC<{ dark: boolean }>;
  /** Which of the two title lines is highlighted, and how. */
  hl: { line: 'a' | 'b'; style: Highlight };
}

const SLIDES: Slide[] = [
  { key: 's1', Scene: StorefrontScene, hl: { line: 'a', style: 'pill' } },
  { key: 's2', Scene: ScanScene, hl: { line: 'b', style: 'marker' } },
  { key: 's3', Scene: ReferScene, hl: { line: 'a', style: 'pill' } },
];

interface WelcomeCarouselProps {
  userId: string;
  theme: 'light' | 'dark';
  onClose: () => void;
  /** Slide to open on (previews only). */
  startAt?: number;
}

export const WelcomeCarousel: React.FC<WelcomeCarouselProps> = ({ userId, theme, onClose, startAt = 0 }) => {
  const { t, locale } = useTranslation();
  const dark = theme === 'dark';
  // Wide letter-spacing suits Latin caps but breaks Indic scripts apart.
  const kickerTracking = locale === 'en' ? 'uppercase tracking-[0.16em]' : 'tracking-normal';
  const [index, setIndex] = useState(startAt);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closing, setClosing] = useState(false);
  const startX = useRef<number | null>(null);
  const startY = useRef(0);
  const width = useRef(1);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const last = index === SLIDES.length - 1;

  const close = useCallback(() => {
    if (closing) return;
    markWelcomeSeen(userId);
    setClosing(true);
    setTimeout(onClose, 260);
  }, [closing, onClose, userId]);

  const go = useCallback((i: number) => setIndex(Math.max(0, Math.min(SLIDES.length - 1, i))), []);
  const next = useCallback(() => (last ? close() : go(index + 1)), [last, close, go, index]);

  // Android back: previous slide, or close on the first one.
  useEffect(() => {
    welcomeBack.handler = () => (index > 0 ? go(index - 1) : close());
    return () => { welcomeBack.handler = null; };
  }, [index, go, close]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') go(index + 1);
      else if (e.key === 'ArrowLeft') go(index - 1);
      else if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, go, close]);

  // Keyboard users start on the primary button; no ring for touch (focus-visible only).
  useEffect(() => { primaryRef.current?.focus({ preventScroll: true, focusVisible: false } as FocusOptions); }, []);

  // Swipe: horizontal drags move the track; a flick past 18% of the width (or 50px) changes slide.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    startX.current = e.clientX;
    startY.current = e.clientY;
    width.current = e.currentTarget.getBoundingClientRect().width || 1;
    setDragging(true);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startX.current === null) return;
    const dx = e.clientX - startX.current;
    if (Math.abs(dx) < Math.abs(e.clientY - startY.current) && Math.abs(dx) < 8) return;
    // Rubber-band at the ends.
    const edge = (index === 0 && dx > 0) || (last && dx < 0);
    setDrag(edge ? dx * 0.3 : dx);
  };
  const onPointerEnd = () => {
    if (startX.current === null) return;
    const threshold = Math.min(50, width.current * 0.18);
    if (drag <= -threshold) go(index + 1);
    else if (drag >= threshold) go(index - 1);
    startX.current = null;
    setDrag(0);
    setDragging(false);
  };

  const line = (s: Slide, which: 'a' | 'b') => {
    const text = t(`welcome_${s.key}_${which}`);
    if (s.hl.line !== which) return <span className="block">{text}</span>;
    return s.hl.style === 'pill' ? (
      <span className="mb-1 inline-block -rotate-1 rounded-2xl bg-gradient-to-r from-violet-600 to-purple-500 px-3.5 py-1 text-white shadow-[0_10px_24px_-10px_rgba(124,58,237,0.9)]">
        {text}
      </span>
    ) : (
      <span className={`inline px-1 ${dark ? 'bg-[linear-gradient(transparent_58%,#7C3AED_58%,#7C3AED_92%,transparent_92%)] text-amber-300' : 'bg-[linear-gradient(transparent_58%,#FDE047_58%,#FDE047_92%,transparent_92%)] text-violet-700'}`}>
        {text}
      </span>
    );
  };

  return (
    <div
      className={`wc-root fixed inset-0 z-[10000] flex items-center justify-center px-4 ${closing ? 'wc-out' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-roledescription="carousel"
      aria-label={t('welcome_s1_kicker')}
    >
      <style>{WC_CSS}</style>
      {/* No tap-outside dismiss: it's shown once, so an accidental tap shouldn't lose it. Skip is explicit. */}
      <div className="wc-fade absolute inset-0 bg-slate-950/65 backdrop-blur-[3px]" />

      <div
        className={`wc-rise relative w-full max-w-[400px] overflow-hidden rounded-[30px] shadow-[0_30px_80px_-20px_rgba(46,16,101,0.6)] ${
          dark ? 'bg-slate-900 ring-1 ring-white/10' : 'bg-white'
        }`}
      >
        {/* Scene backdrop: warm yellow → violet wash with a swoosh, like the brand posters */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-[272px]"
          style={{
            background: dark
              ? 'radial-gradient(120% 90% at 0% 0%, rgba(250,204,21,0.16), transparent 55%), linear-gradient(160deg, #2E1065 0%, #1E1B4B 70%)'
              : 'radial-gradient(120% 90% at 0% 0%, #FEF3C7 0%, transparent 55%), linear-gradient(160deg, #FFFBEB 0%, #F5F3FF 55%, #EDE9FE 100%)',
          }}
        >
          <svg viewBox="0 0 400 60" preserveAspectRatio="none" className="absolute bottom-0 h-[46px] w-full">
            <path d="M0 34C90 6 190 4 268 22s104 20 132 12V60H0z" fill={C.violet} opacity={dark ? 0.55 : 0.9} />
            <path d="M0 40C100 18 200 22 280 36s96 12 120 6V60H0z" fill={C.yellow} opacity={dark ? 0.5 : 0.95} />
            <path d="M0 48C110 30 210 36 290 46s90 6 110 2V60H0z" fill={dark ? '#0F172A' : C.white} />
          </svg>
        </div>

        {/* Brand + skip */}
        <div className="relative z-10 flex items-center justify-between px-5 pt-4">
          <div className="flex items-center gap-2">
            <DealProLogo className="h-8 w-8 rounded-xl object-contain" />
            <span className={`text-[17px] font-extrabold tracking-tight ${dark ? 'text-white' : 'text-violet-800'}`}>
              DealFynd<sup className="ml-0.5 text-[8px] font-bold opacity-70">™</sup>
            </span>
          </div>
          <button
            type="button"
            onClick={close}
            className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-opacity ${last ? 'pointer-events-none opacity-0' : 'opacity-100'} ${
              dark ? 'bg-white/10 text-slate-200 active:bg-white/20' : 'bg-white/80 text-slate-600 shadow-sm active:bg-white'
            }`}
            tabIndex={last ? -1 : 0}
          >
            {t('welcome_skip')}
          </button>
        </div>

        {/* Track */}
        <div
          className="relative z-10 touch-pan-y select-none overflow-hidden"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onPointerLeave={onPointerEnd}
        >
          <div
            className="flex"
            style={{
              transform: `translateX(calc(${-index * 100}% + ${drag}px))`,
              transition: dragging ? 'none' : 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {SLIDES.map((s, i) => {
              const active = i === index;
              return (
                <section
                  key={s.key}
                  className={`w-full shrink-0 ${active ? 'wc-play' : ''}`}
                  aria-hidden={!active}
                  aria-roledescription="slide"
                  aria-label={`${i + 1} / ${SLIDES.length}`}
                >
                  <div className="mx-auto h-[214px] w-full max-w-[360px] px-2">
                    <s.Scene dark={dark} />
                  </div>
                  <div className="px-6 pb-1 pt-5 text-center">
                    <p className={`wc-text inline-flex items-center gap-1.5 text-[11px] font-bold ${kickerTracking} text-violet-500`} style={{ animationDelay: '60ms' }}>
                      <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                      {t(`welcome_${s.key}_kicker`)}
                    </p>
                    <h2
                      className={`wc-text mt-2.5 text-[26px] font-black leading-[1.18] tracking-tight ${dark ? 'text-white' : 'text-slate-900'}`}
                      style={{ animationDelay: '140ms' }}
                    >
                      {line(s, 'a')}
                      {line(s, 'b')}
                    </h2>
                    <p
                      className={`wc-text mx-auto mt-3 max-w-[310px] text-[14px] leading-relaxed ${dark ? 'text-slate-400' : 'text-slate-500'}`}
                      style={{ animationDelay: '220ms' }}
                    >
                      {t(`welcome_${s.key}_body`)}
                    </p>
                  </div>
                </section>
              );
            })}
          </div>
        </div>

        {/* Dots + primary action */}
        <div className="relative z-10 flex items-center justify-between gap-4 px-6 pb-6 pt-5">
          <div className="flex items-center gap-1.5">
            {SLIDES.map((s, i) => (
              <button
                key={s.key}
                type="button"
                onClick={() => go(i)}
                aria-label={`${i + 1} / ${SLIDES.length}`}
                aria-current={i === index}
                className={`h-2 rounded-full transition-all duration-300 ${
                  i === index ? 'w-7 bg-gradient-to-r from-violet-600 to-fuchsia-500' : `w-2 ${dark ? 'bg-slate-700' : 'bg-slate-200'}`
                }`}
              />
            ))}
          </div>
          <button
            ref={primaryRef}
            type="button"
            onClick={next}
            className={`flex h-12 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-fuchsia-600 font-bold text-white shadow-[0_12px_28px_-12px_rgba(124,58,237,0.95)] outline-none focus-visible:ring-2 focus-visible:ring-violet-300 transition-all duration-300 active:scale-[0.97] ${
              last ? 'min-w-[170px] px-6 text-[15px]' : 'min-w-[112px] px-5 text-[14px]'
            }`}
          >
            {last ? t('welcome_start') : t('welcome_next')}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

/* Animations run only on the visible slide (.wc-play), so hidden slides cost nothing and replay on arrival. */
const WC_CSS = `
@keyframes wcFade { from { opacity: 0 } to { opacity: 1 } }
@keyframes wcRise { from { opacity: 0; transform: translateY(28px) scale(.96) } to { opacity: 1; transform: none } }
@keyframes wcUp { from { opacity: 0; transform: translateY(12px) } to { opacity: 1; transform: none } }
@keyframes wcFloat { from { transform: translateY(0) } to { transform: translateY(-6px) } }
@keyframes wcSwing { 0%,100% { transform: rotate(-5deg) } 50% { transform: rotate(6deg) } }
@keyframes wcTwinkle { 0%,100% { opacity: .25; transform: scale(.6) } 50% { opacity: 1; transform: scale(1) } }
@keyframes wcBreathe { 0%,100% { transform: scale(.94); opacity: .85 } 50% { transform: scale(1.04); opacity: 1 } }
@keyframes wcScan { 0%,100% { transform: translateY(0) } 50% { transform: translateY(42px) } }
@keyframes wcPop { 0%,35% { transform: scale(0) } 45% { transform: scale(1.18) } 52%,88% { transform: scale(1) } 100% { transform: scale(0) } }
@keyframes wcPopOnce { 0% { transform: scale(0) } 70% { transform: scale(1.12) } 100% { transform: scale(1) } }
@keyframes wcIn { from { opacity: 0; transform: scale(.3) } to { opacity: 1; transform: scale(1) } }
@keyframes wcDash { to { stroke-dashoffset: -20 } }
@keyframes wcFlow { to { stroke-dashoffset: -16 } }
@keyframes wcRing { 0% { transform: scale(.92); opacity: .9 } 100% { transform: scale(1.35); opacity: 0 } }
.wc-root .wc-fade { animation: wcFade .3s ease-out both }
.wc-root .wc-rise { animation: wcRise .55s cubic-bezier(.22,1,.36,1) both }
.wc-root.wc-out { opacity: 0; transition: opacity .25s ease }
.wc-play .wc-text { animation: wcUp .55s cubic-bezier(.22,1,.36,1) both }
.wc-play .wc-float { animation: wcFloat 2.6s ease-in-out infinite alternate }
.wc-play .wc-float-slow { animation: wcFloat 3.4s ease-in-out infinite alternate-reverse }
.wc-play .wc-swing { animation: wcSwing 2.8s ease-in-out infinite }
.wc-play .wc-twinkle { animation: wcTwinkle 2.2s ease-in-out infinite }
.wc-play .wc-breathe { animation: wcBreathe 4s ease-in-out infinite }
.wc-play .wc-scan { animation: wcScan 2.4s ease-in-out infinite }
.wc-play .wc-pop { animation: wcPop 2.4s ease-in-out infinite }
.wc-play .wc-pop-once { animation: wcPopOnce .5s cubic-bezier(.34,1.56,.64,1) both }
.wc-play .wc-in { animation: wcIn .5s cubic-bezier(.34,1.56,.64,1) both }
.wc-play .wc-dash { animation: wcDash 1s linear infinite }
.wc-play .wc-flow { animation: wcFlow 1.1s linear infinite }
.wc-play .wc-ring { animation: wcRing 2.2s ease-out infinite }
@media (prefers-reduced-motion: reduce) {
  .wc-root *, .wc-root.wc-out { animation: none !important; transition: none !important }
}
`;
