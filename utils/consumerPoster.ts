import QRCode from 'qrcode';

/**
 * "Download DealFynd" A4 posters (300 dpi) for a merchant to print and put up in the store.
 *
 * Each poster is bilingual (English + one Indian language). We pick the language from the
 * store's state, then paint the merchant's OWN QR (consumer Play listing + their referral
 * code) over the poster's generic QR, with the code printed under it, so every customer who
 * installs from the poster is credited to this store.
 *
 * `qr` is the bounding box of the poster's original QR modules, in poster pixels (measured
 * from the artwork). The poster's white rounded box around it supplies the quiet zone.
 * The bottom-right "Are you a merchant?" QR is left as designed (merchant app listing).
 */
export type PosterLang = 'ta' | 'kn' | 'hi';

interface PosterSpec {
  file: string;
  label: string;
  qr: { x0: number; y0: number; x1: number; y1: number };
}

export const POSTERS: Record<PosterLang, PosterSpec> = {
  ta: { file: 'consumer-ta.jpg', label: 'Tamil', qr: { x0: 964, y0: 1203, x1: 1638, y1: 1877 } },
  kn: { file: 'consumer-kn.jpg', label: 'Kannada', qr: { x0: 949, y0: 1169, x1: 1668, y1: 1888 } },
  hi: { file: 'consumer-hi.jpg', label: 'Hindi', qr: { x0: 940, y0: 1189, x1: 1659, y1: 1908 } },
};

/** Tamil Nadu / Puducherry → Tamil, Karnataka → Kannada, anywhere else → Hindi. Every poster also carries English. */
export const posterLangForState = (state?: string | null): PosterLang => {
  const s = (state || '').toLowerCase();
  if (/tamil|puducherry|pondicherry/.test(s)) return 'ta';
  if (/karnataka/.test(s)) return 'kn';
  return 'hi';
};

export const posterUrl = (lang: PosterLang) => `${import.meta.env.BASE_URL}assets/posters/${POSTERS[lang].file}`;

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src}`));
    img.src = src;
  });

const roundRect = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

/**
 * Full-resolution poster with the store's QR and referral code. `qrText` is what the QR encodes.
 * Scan-safety: error correction H, dark navy on pure white, ≥4-module quiet zone from the poster's
 * white box, centre badge kept to ~14% of the width (well inside what level H recovers).
 */
export async function renderConsumerPoster(lang: PosterLang, qrText: string, referralCode: string): Promise<HTMLCanvasElement> {
  const spec = POSTERS[lang];
  const poster = await loadImage(posterUrl(lang));
  const canvas = document.createElement('canvas');
  canvas.width = poster.naturalWidth;
  canvas.height = poster.naturalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(poster, 0, 0);

  const { x0, y0, x1, y1 } = spec.qr;
  const side = Math.min(x1 - x0, y1 - y0);
  const cx = (x0 + x1) / 2;

  // Clear the original QR (slightly beyond its modules; the poster's white box surrounds this).
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x0 - 16, y0 - 16, x1 - x0 + 32, y1 - y0 + 32, 24);
  ctx.fill();

  // New QR on top, leaving room for the code line underneath.
  const codeBand = Math.round(side * 0.15);
  const q = side - codeBand;
  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrText, {
    width: q,
    margin: 0,
    errorCorrectionLevel: 'H',
    color: { dark: '#0f172a', light: '#ffffff' },
  });
  ctx.imageSmoothingEnabled = false; // crisp module edges
  ctx.drawImage(qrCanvas, Math.round(cx - q / 2), y0, q, q);
  ctx.imageSmoothingEnabled = true;

  // Centre badge: DealFynd-yellow tile with a "%", echoing the poster's own QR.
  const badge = Math.round(q * 0.14);
  const bx = cx - badge / 2, by = y0 + q / 2 - badge / 2;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, bx - 10, by - 10, badge + 20, badge + 20, 18);
  ctx.fill();
  ctx.fillStyle = '#FACC15';
  roundRect(ctx, bx, by, badge, badge, 14);
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = `900 ${Math.round(badge * 0.62)}px Inter, Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('%', cx, by + badge / 2 + badge * 0.03);

  // Referral code, for typing in by hand (the Play referrer isn't read on install yet).
  ctx.fillStyle = '#0f172a';
  ctx.textBaseline = 'alphabetic';
  const codeSize = Math.round(codeBand * 0.62);
  ctx.font = `800 ${codeSize}px "Courier New", monospace`;
  ctx.fillText(`CODE: ${referralCode}`, cx, y0 + side + Math.round(codeBand * 0.05), side);

  return canvas;
}
