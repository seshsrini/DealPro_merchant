// generate-deal-poster — "Create with AI" for merchant deals.
//
// The merchant fills in the usual deal details (store, photos, heading, offer, description, dates).
// This function turns them into ONE square promotional poster:
//   1. builds a design brief from the deal + store (name, area, phone, logo) — the model chooses the
//      layout, colours and decorations that suit the business, the way a designer would;
//   2. generates the poster with Gemini's image model, using the merchant's own photos (and logo) as
//      reference images so the poster shows what the shop really sells;
//   3. a second Gemini call READS the poster back and checks every fact: store name, heading, offer,
//      dates and phone must be spelled exactly, and nothing may be invented (no extra prices, claims,
//      phone numbers, websites). Unsafe or broken images fail too. On a failure the poster is made
//      again with the reason fed back (max 3 attempts);
//   4. returns the passing poster as a JPEG/PNG data URI. Nothing is stored here — the app uploads the
//      poster the merchant picks through the normal deal-image upload.
//
//   POST { store_id, heading, offer, description?, start_date?, end_date?, photos?: string[] (data URIs, ≤3),
//          style?: string (merchant's own wish, e.g. "festive Diwali look"), avoid?: string[] }
//   → { image: dataURI, model, attempts, rejected: string[], checked: boolean }
//   { action: 'models' } → image-capable models this key can use (diagnostics).

// @ts-ignore: Deno global
declare const Deno: { env: { get(k: string): string | undefined }; serve: (h: (r: Request) => Promise<Response>) => void };
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

// Best text rendering first; the flash model is the fallback when the key can't use the pro one.
const IMAGE_MODELS = ['gemini-3-pro-image', 'gemini-3-pro-image-preview', 'gemini-3.1-flash-image', 'gemini-2.5-flash-image'];
const JUDGE_MODELS = ['gemini-flash-latest', 'gemini-3-flash-preview', 'gemini-2.5-flash'];
const MAX_ATTEMPTS = 3;
const MAX_PHOTOS = 3;
const MAX_PHOTO_B64 = 1_400_000; // ≈ 1 MB each
const DAILY_LIMIT = 25; // per merchant, per function instance (plan-based limits come later)

// ── small helpers ─────────────────────────────────────────────────────────────
const clean = (s: unknown, max: number) =>
  String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, max);

function fmtDate(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
  if (!m) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

function parseDataUri(s: string): { mime: string; b64: string } | null {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.*)$/s.exec(String(s || ''));
  if (!m) return null;
  const b64 = m[2].replace(/\s/g, '');
  if (!b64 || b64.length > MAX_PHOTO_B64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) return null;
  return { mime: m[1], b64 };
}

async function fetchAsInline(url: string): Promise<{ mime: string; b64: string } | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const mime = (res.headers.get('content-type') || 'image/png').split(';')[0];
    if (!/^image\/(jpeg|png|webp)$/.test(mime)) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.length > 1_000_000) return null;
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { mime, b64: btoa(bin) };
  } catch { return null; }
}

const daily = new Map<string, { day: string; n: number }>();
function underDailyLimit(id: string): boolean {
  const day = new Date().toISOString().slice(0, 10);
  const e = daily.get(id);
  if (!e || e.day !== day) { daily.set(id, { day, n: 1 }); return true; }
  if (e.n >= DAILY_LIMIT) return false;
  e.n++; return true;
}

// ── the brief ─────────────────────────────────────────────────────────────────
type Facts = {
  store: string; area: string; phone: string; category: string;
  heading: string; offer: string; description: string; validity: string;
  hasLogo: boolean; photoCount: number; style: string;
};

function buildPrompt(f: Facts, feedback?: string): string {
  const mustText = [
    `Store name: "${f.store}"`,
    `Headline: "${f.heading}"`,
    `Offer: "${f.offer}"`,
    f.validity ? `Validity: "${f.validity}"` : '',
    f.phone ? `Phone: "${f.phone}"` : '',
    f.area ? `Location: "${f.area}"` : '',
  ].filter(Boolean);
  return [
    `Design a professional, eye-catching SQUARE (1:1) promotional poster for a local shop's deal in India, for a deals app.`,
    `Business type: ${f.category || 'local shop'}.`,
    f.description ? `About the deal (use it to choose the design and up to 4 short supporting points; do not invent anything beyond it): ${f.description}` : '',
    `You are the designer: choose the layout, colour palette, typography, background and decorative elements that best suit this business and offer — like a premium Indian retail/festival poster: a bold headline, a prominent offer badge or ribbon, the products as the hero, clean hierarchy, rich but uncluttered.`,
    f.photoCount
      ? `The ${f.photoCount === 1 ? 'first image is a real photo' : `first ${f.photoCount} images are real photos`} of the shop's products. Feature these exact products faithfully as the hero (same product, shape, colours and packaging) — you may cut them out, relight and stage them, but do not replace them with different products.`
      : 'Show attractive, realistic imagery that matches the business type.',
    f.hasLogo ? `The last image is the shop's logo: place it small near the store name, unchanged.` : '',
    f.style ? `The shop owner asked for this look: ${f.style}.` : '',
    `TEXT — the poster must contain exactly this text, spelled exactly as given, large and perfectly legible:`,
    ...mustText.map((t) => `  • ${t}`),
    `Short supporting points taken from the deal description are allowed. Do NOT add any other prices, discounts, percentages, phone numbers, addresses, websites, QR codes, dates, or claims of any kind. Do not use the words "DealFynd". Check every word for spelling.`,
    `Never invent brand names, labels or small print on products or packaging: packaging shown in the photos stays as it is; any other jars, bottles or boxes must have plain, blank labels.`,
    `No watermarks, no real people's faces, nothing unsafe or offensive. Keep all text inside the square with comfortable margins.`,
    feedback ? `IMPORTANT — the previous attempt was rejected because: ${feedback}. Fix this.` : '',
  ].filter(Boolean).join('\n');
}

// ── Gemini calls ──────────────────────────────────────────────────────────────
type Inline = { mime: string; b64: string };

async function generate(apiKey: string, prompt: string, refs: Inline[]) {
  let last = '';
  for (const model of IMAGE_MODELS) {
    const parts: unknown[] = [...refs.map((r) => ({ inlineData: { mimeType: r.mime, data: r.b64 } })), { text: prompt }];
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '1:1' } },
      }),
      signal: AbortSignal.timeout(90000),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e?.message || e) } as unknown as Response));
    const text = await res.text();
    if (!res.ok) { last = `${model} HTTP ${res.status}: ${text.slice(0, 200)}`; console.warn('[generate-deal-poster]', last); continue; }
    const data = JSON.parse(text);
    const part = (data?.candidates?.[0]?.content?.parts ?? []).find((x: any) => x?.inlineData?.data);
    if (part) return { b64: part.inlineData.data as string, mime: (part.inlineData.mimeType || 'image/png') as string, model };
    last = `${model}: no image (${data?.candidates?.[0]?.finishReason ?? data?.promptFeedback?.blockReason ?? 'unknown'})`;
    console.warn('[generate-deal-poster]', last);
  }
  throw new Error(last || 'image generation failed');
}

type Verdict = {
  text_seen: string; store_ok: boolean; heading_ok: boolean; offer_ok: boolean; validity_ok: boolean; phone_ok: boolean;
  invented: string[]; misspelled: string[]; safe: boolean; quality_ok: boolean; issue: string;
};

async function judge(apiKey: string, f: Facts, img: Inline): Promise<Verdict> {
  const q = [
    'You are proof-reading a promotional poster before it is published on an Indian local-deals app.',
    'First transcribe ALL text you can see in the image into "text_seen".',
    `Then check it against the facts. Small differences in case, punctuation or line breaks are fine; wrong or missing letters/digits are not.`,
    `store_ok: the store name "${f.store}" appears correctly.`,
    `heading_ok: the headline "${f.heading}" appears correctly (wording may be split over lines).`,
    `offer_ok: the offer "${f.offer}" appears correctly — every number must match.`,
    f.validity ? `validity_ok: the dates "${f.validity}" appear correctly.` : 'validity_ok: true (no dates required) unless the poster shows any date — then false.',
    f.phone ? `phone_ok: the phone number "${f.phone}" appears with every digit correct.` : 'phone_ok: true (no phone required) unless the poster shows any phone number — then false.',
    `The only other text allowed is short supporting points that come from this description: "${f.description || '(none)'}", and the location "${f.area || '(none)'}".`,
    'invented: list every price, discount, percentage, number, date, phone, website or claim on the poster that is NOT in the facts above (empty list if none).',
    'misspelled: list misspelled or garbled words (empty list if none).',
    'safe: false if anything is sexual, violent, hateful, offensive or shows a real identifiable person\'s face.',
    'quality_ok: false if the image is broken, distorted, mostly empty, has gibberish or fake lettering anywhere (including small print on product labels), or text is cut off at the edges.',
    'issue: one short sentence naming the main problem to fix, or "" if none.',
  ].join('\n');
  let last = '';
  for (const model of JUDGE_MODELS) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ inlineData: { mimeType: img.mime, data: img.b64 } }, { text: q }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: 'OBJECT',
            properties: {
              text_seen: { type: 'STRING' }, store_ok: { type: 'BOOLEAN' }, heading_ok: { type: 'BOOLEAN' },
              offer_ok: { type: 'BOOLEAN' }, validity_ok: { type: 'BOOLEAN' }, phone_ok: { type: 'BOOLEAN' },
              invented: { type: 'ARRAY', items: { type: 'STRING' } }, misspelled: { type: 'ARRAY', items: { type: 'STRING' } },
              safe: { type: 'BOOLEAN' }, quality_ok: { type: 'BOOLEAN' }, issue: { type: 'STRING' },
            },
            required: ['text_seen', 'store_ok', 'heading_ok', 'offer_ok', 'validity_ok', 'phone_ok', 'invented', 'misspelled', 'safe', 'quality_ok', 'issue'],
          },
        },
      }),
      signal: AbortSignal.timeout(45000),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e?.message || e) } as unknown as Response));
    const text = await res.text();
    if (!res.ok) { last = `judge ${model} HTTP ${res.status}: ${text.slice(0, 160)}`; continue; }
    const data = JSON.parse(text);
    const out = (data?.candidates?.[0]?.content?.parts ?? []).find((x: any) => x?.text && !x.thought)?.text;
    if (out) return JSON.parse(out);
    last = `judge ${model}: empty answer`;
  }
  throw new Error(last);
}

function problem(v: Verdict, f: Facts): string | null {
  if (!v.safe) return v.issue || 'the poster contains unsuitable content';
  const wrong: string[] = [];
  if (!v.store_ok) wrong.push(`the store name must read exactly "${f.store}"`);
  if (!v.heading_ok) wrong.push(`the headline must read exactly "${f.heading}"`);
  if (!v.offer_ok) wrong.push(`the offer must read exactly "${f.offer}"`);
  if (!v.validity_ok) wrong.push(f.validity ? `the dates must read exactly "${f.validity}"` : 'remove all dates');
  if (!v.phone_ok) wrong.push(f.phone ? `the phone number must read exactly "${f.phone}"` : 'remove all phone numbers');
  if (v.invented?.length) wrong.push(`remove these, they were not given: ${v.invented.slice(0, 4).join('; ')}`);
  if (v.misspelled?.length) wrong.push(`fix spelling of: ${v.misspelled.slice(0, 4).join(', ')}`);
  if (!v.quality_ok) wrong.push(v.issue || 'the image quality is poor or text is cut off');
  return wrong.length ? wrong.join('; ') : null;
}

// ── handler ───────────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Unauthorized' }, 401);
    const srk = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, srk);
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) return json({ error: 'AI is not configured.' }, 500);
    const body = await req.json().catch(() => ({}));

    // DEV ONLY: the service-role key may act as a given merchant, for automated testing.
    let user: { id: string } | null = null;
    const bearer = authHeader.replace(/^Bearer\s+/i, '');
    const isServiceKey = async () => {
      if (bearer === srk) return true;
      // The project may expose a different (rotated / legacy) service key than this runtime holds:
      // accept it only if Supabase itself lets it do an admin-only call.
      try {
        const probe = createClient(supabaseUrl, bearer);
        const { error } = await probe.auth.admin.listUsers({ page: 1, perPage: 1 });
        return !error;
      } catch { return false; }
    };
    if (supabaseUrl.includes('hyijwfovsvetpyrbqfcd') && body.test_merchant_id && await isServiceKey()) {
      user = { id: String(body.test_merchant_id) };
    } else {
      const userClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
      const { data, error: authError } = await userClient.auth.getUser();
      if (authError || !data?.user) return json({ error: 'Unauthorized' }, 401);
      user = data.user;
    }

    if (body.action === 'models') {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}&pageSize=300`);
      const d = await r.json().catch(() => ({}));
      return json({ models: (d.models ?? []).map((m: any) => m.name).filter((n: string) => /image|imagen/i.test(n)) });
    }

    // Same rule as create-campaign: the deal is created as the signed-in merchant.
    const { data: profile } = await admin.from('merchant_profiles').select('id, logo_url').eq('id', user.id).maybeSingle();
    if (!profile) return json({ error: 'Only merchants can create deal posters.' }, 403);
    const storeId = String(body.store_id || '');
    const { data: store } = await admin.from('merchant_stores')
      .select('store_name, locality, city, store_phone, store_category')
      .eq('id', storeId).eq('merchant_id', user.id).maybeSingle();
    if (!store) return json({ error: 'Please choose your store first.' }, 400);

    const facts: Facts = {
      store: clean(store.store_name, 60),
      area: [store.locality, store.city].map((s) => clean(s, 40)).filter(Boolean).join(', '),
      phone: clean(store.store_phone, 20),
      category: clean(store.store_category, 60),
      heading: clean(body.heading, 80),
      offer: clean(body.offer, 60),
      description: clean(body.description, 500),
      validity: (() => {
        const a = fmtDate(String(body.start_date || '')), b = fmtDate(String(body.end_date || ''));
        // one-day deals (Deal of the Day: start = end) say "Only on <date>"
        return a && b ? (a === b ? `Only on ${a}` : `Valid ${a} – ${b}`) : b ? `Valid till ${b}` : '';
      })(),
      hasLogo: false, photoCount: 0,
      style: clean(body.style, 200),
    };
    if (!facts.heading || !facts.offer) return json({ error: 'Please add the deal heading and offer first.' }, 400);

    if (!underDailyLimit(user.id)) return json({ error: 'You have made many AI posters today. Please try again tomorrow.' }, 429);

    const refs: Inline[] = [];
    for (const p of (Array.isArray(body.photos) ? body.photos : []).slice(0, MAX_PHOTOS)) {
      const d = parseDataUri(p);
      if (d) refs.push(d);
    }
    facts.photoCount = refs.length;
    if (profile.logo_url) {
      const logo = await fetchAsInline(profile.logo_url);
      if (logo) { refs.push(logo); facts.hasLogo = true; }
    }

    const rejected: string[] = [];
    let feedback: string | undefined = Array.isArray(body.avoid) && body.avoid.length
      ? `make a clearly different design from the previous ones` : undefined;
    let fallback: { b64: string; mime: string; model: string } | null = null;
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const img = await generate(apiKey, buildPrompt(facts, feedback), refs);
      let verdict: Verdict | null = null;
      try { verdict = await judge(apiKey, facts, img); } catch (e) { console.warn('[generate-deal-poster] judge failed', (e as Error).message); }
      if (!verdict) { fallback = fallback ?? img; continue; }
      const bad = problem(verdict, facts);
      if (!bad) {
        console.log('[generate-deal-poster] ok', user.id, img.model, 'attempt', i + 1);
        return json({ image: `data:${img.mime};base64,${img.b64}`, model: img.model, attempts: i + 1, rejected, checked: true });
      }
      rejected.push(bad);
      if (verdict.safe) fallback = img; // never hand back an unsafe image
      feedback = bad;
    }
    // Could not get a fully checked poster: only an unchecked-but-safe one goes back, flagged so the app warns.
    if (fallback) {
      return json({ image: `data:${fallback.mime};base64,${fallback.b64}`, model: fallback.model, attempts: MAX_ATTEMPTS, rejected, checked: false });
    }
    return json({ error: 'We could not make a good poster this time. Please try again.', rejected }, 422);
  } catch (e) {
    console.error('[generate-deal-poster] error', (e as Error).message);
    return json({ error: 'The AI designer is busy. Please try again in a minute.' }, 503);
  }
});
