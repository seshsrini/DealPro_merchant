// "Create with AI" — client side of the generate-deal-poster edge function.
import { supabase } from './supabaseClient';

export interface PosterRequest {
  storeId: string;
  heading: string;
  offer: string;
  description?: string;
  startDate?: string;
  endDate?: string;
  /** Deal of the Day: its one date (the poster says "Only on <date>"). */
  dealDate?: string;
  /** Merchant's product photos: Files (not yet uploaded) or URLs (already uploaded). Max 3 are sent. */
  photos: (File | string)[];
  /** Optional look the merchant asks for, e.g. "festive Diwali look". */
  style?: string;
  /** True when asking for another option — the AI is told to make a clearly different design. */
  another?: boolean;
}

export interface PosterResult {
  /** data:image/...;base64,... */
  image: string;
  model: string;
  /** false = the AI's proof-read could not confirm every word; the merchant must check the text. */
  checked: boolean;
}

/** File name marker: deals whose cover carries it are AI posters, so the wizard never paints a banner over them. */
export const AI_POSTER_MARK = 'ai-poster';
export const isAiPosterName = (name?: string | null) => !!name && name.includes(AI_POSTER_MARK);

// Wizard entry mode: the New Deal chooser sets it, the wizard (CampaignWizard or DotdWizard) reads it once on mount.
export type WizardKind = 'deal' | 'dotd';
const MODE_KEY: Record<WizardKind, string> = { deal: 'dealfynd_campaign_wizard_mode', dotd: 'dealfynd_dotd_wizard_mode' };
export const setWizardAiMode = (on: boolean, kind: WizardKind = 'deal') => {
  try { on ? sessionStorage.setItem(MODE_KEY[kind], 'ai') : sessionStorage.removeItem(MODE_KEY[kind]); } catch { /* ignore */ }
};
/** Read without clearing (React may run state initialisers twice); clear it with clearWizardAiMode() after mount. */
export const readWizardAiMode = (kind: WizardKind = 'deal'): boolean => {
  try { return sessionStorage.getItem(MODE_KEY[kind]) === 'ai'; } catch { return false; }
};
export const clearWizardAiMode = (kind: WizardKind = 'deal') => { try { sessionStorage.removeItem(MODE_KEY[kind]); } catch { /* ignore */ } };

/** Downscale any photo to ≤1024px JPEG data URI (keeps the request small). */
async function toDataUri(src: File | string, max = 1024): Promise<string | null> {
  try {
    const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src;
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image();
        i.crossOrigin = 'anonymous';
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k);
      c.height = Math.round(img.naturalHeight * k);
      const x = c.getContext('2d');
      if (!x) return null;
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85);
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

export async function dataUriToFile(dataUri: string): Promise<File> {
  const blob = await (await fetch(dataUri)).blob();
  const ext = blob.type === 'image/png' ? 'png' : 'jpg';
  return new File([blob], `${AI_POSTER_MARK}-${Date.now()}.${ext}`, { type: blob.type || 'image/jpeg' });
}

export async function generateDealPoster(r: PosterRequest): Promise<PosterResult> {
  const photos = (await Promise.all(r.photos.slice(0, 3).map((p) => toDataUri(p)))).filter(Boolean) as string[];
  const { data, error } = await supabase.functions.invoke('generate-deal-poster', {
    body: {
      store_id: r.storeId,
      heading: r.heading,
      offer: r.offer,
      description: r.description || '',
      start_date: r.dealDate || r.startDate || '',
      end_date: r.dealDate || r.endDate || '',
      photos,
      style: r.style || '',
      avoid: r.another ? ['previous'] : [],
    },
  });
  if (error) {
    // Surface the function's own message (it is written for merchants).
    let msg = 'The AI designer is busy. Please try again in a minute.';
    try {
      const ctx: any = (error as any).context;
      const j = ctx && typeof ctx.json === 'function' ? await ctx.json() : null;
      if (j?.error) msg = j.error;
    } catch { /* keep default */ }
    throw new Error(msg);
  }
  if (!data?.image) throw new Error(data?.error || 'We could not make a poster this time. Please try again.');
  return { image: data.image, model: data.model, checked: !!data.checked };
}
