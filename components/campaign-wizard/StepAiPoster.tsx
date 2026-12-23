import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Loader2, RefreshCw, CheckCircle2, AlertTriangle, Wand2 } from 'lucide-react';
import { floatIn } from './floatIn';
import { generateDealPoster, dataUriToFile } from '../../services/dealPosterService';
import { addCampaignService } from '../../services/addCampaignService';

// "Create with AI" — the AI designs a poster from the deal details the merchant entered.
// The merchant can ask for more designs, pick one, and it becomes the deal's cover image.

interface StepAiPosterProps {
  merchantId: string;
  storeId: string;
  heading: string;
  offer: string;
  description: string;
  startDate: string;
  endDate: string;
  /** Deal of the Day: its one date (the poster then says "Only on <date>"). */
  dealDate?: string;
  /** The merchant's own product photos (Files or uploaded URLs), the AI's reference images. */
  photos: (File | string)[];
  /** URL of the poster already chosen for this deal, if any. */
  currentPosterUrl: string | null;
  onApply: (poster: { url: string; imageName: string }) => void;
  onNext: () => void;
  onBack: () => void;
  theme: 'light' | 'dark';
}

type Option = { image: string; checked: boolean };

const WAIT_LINES = [
  'Reading your deal details…',
  'Choosing a design that suits your shop…',
  'Placing your product photos…',
  'Writing your offer in big, bold letters…',
  'Proof-reading every word and number…',
  'Adding the finishing touches…',
];

export const StepAiPoster: React.FC<StepAiPosterProps> = ({
  merchantId, storeId, heading, offer, description, startDate, endDate, dealDate, photos,
  currentPosterUrl, onApply, onNext, onBack, theme,
}) => {
  const isDark = theme === 'dark';
  const [visible, setVisible] = useState(false);
  const [options, setOptions] = useState<Option[]>([]);
  const [selected, setSelected] = useState<number>(-1);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [style, setStyle] = useState('');
  const [line, setLine] = useState(0);
  const started = useRef(false);

  useEffect(() => { const t = setTimeout(() => setVisible(true), 50); return () => clearTimeout(t); }, []);
  useEffect(() => {
    if (!busy) return;
    setLine(0);
    const iv = setInterval(() => setLine((l) => Math.min(l + 1, WAIT_LINES.length - 1)), 15000);
    return () => clearInterval(iv);
  }, [busy]);

  const make = async (another: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await generateDealPoster({
        storeId, heading, offer, description, startDate, endDate, dealDate, photos, style: style.trim(), another,
      });
      setOptions((o) => { const n = [...o, { image: r.image, checked: r.checked }].slice(-4); setSelected(n.length - 1); return n; });
    } catch (e: any) {
      setError(e?.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  // First design starts by itself when the merchant arrives here (unless a poster is already chosen).
  useEffect(() => {
    if (started.current || currentPosterUrl) return;
    started.current = true;
    make(false);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const useSelected = async () => {
    const opt = options[selected];
    if (!opt) { if (currentPosterUrl) onNext(); return; }
    setSaving(true);
    setError(null);
    try {
      const file = await dataUriToFile(opt.image);
      const up = await addCampaignService.uploadDealImageDraft(merchantId, file);
      onApply({ url: up.publicUrl, imageName: up.imageName });
      onNext();
    } catch (e: any) {
      setError(e?.message || 'Could not save the poster. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const shown = options[selected]?.image || (options.length === 0 ? currentPosterUrl : null);
  const sub = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className="flex flex-col min-h-full px-6 pt-6">
      <div style={floatIn(0, visible)} className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-5 ${isDark ? 'bg-violet-500/10' : 'bg-violet-50'}`}>
        <Sparkles className="w-8 h-8 text-violet-500" />
      </div>
      <h2 style={floatIn(100, visible)} className={`text-2xl font-bold mb-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
        Your AI poster
      </h2>
      <p style={floatIn(150, visible)} className={`text-sm mb-5 ${sub}`}>
        AI designs a poster from your photos and deal details. Make more designs and pick the one you like.
      </p>

      {/* Preview */}
      <div style={floatIn(200, visible)} className={`relative w-full aspect-square rounded-2xl overflow-hidden mb-3 ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
        {shown && <img src={shown} alt="AI poster" className={`w-full h-full object-cover transition-opacity ${busy ? 'opacity-30' : 'opacity-100'}`} />}
        {busy && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
            <Loader2 className="w-10 h-10 text-violet-500 animate-spin" />
            <p className={`text-sm font-semibold ${isDark ? 'text-white' : 'text-slate-800'}`}>{WAIT_LINES[line]}</p>
            <p className={`text-xs ${sub}`}>This takes 1–2 minutes.</p>
          </div>
        )}
        {!shown && !busy && (
          <div className="absolute inset-0 flex items-center justify-center">
            <Wand2 className={`w-10 h-10 ${sub}`} />
          </div>
        )}
      </div>

      {/* Check status of the selected design */}
      {options[selected] && !busy && (
        options[selected].checked ? (
          <p className="flex items-center gap-1.5 text-xs text-emerald-600 mb-3">
            <CheckCircle2 className="w-4 h-4" /> AI proof-read the text against your details.
          </p>
        ) : (
          <p className={`flex items-start gap-1.5 text-xs mb-3 ${isDark ? 'text-amber-400' : 'text-amber-700'}`}>
            <AlertTriangle className="w-4 h-4 shrink-0" /> Please check the text carefully — the AI could not confirm every word and number. Make another design if anything is wrong.
          </p>
        )
      )}

      {/* Options strip */}
      {options.length > 1 && (
        <div className="flex gap-2 mb-4">
          {options.map((o, i) => (
            <button
              key={i}
              onClick={() => setSelected(i)}
              className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all ${i === selected ? 'border-violet-500 scale-105' : isDark ? 'border-slate-700' : 'border-slate-200'}`}
            >
              <img src={o.image} alt={`Design ${i + 1}`} className="w-full h-full object-cover" />
            </button>
          ))}
        </div>
      )}

      {/* Optional style wish + more designs */}
      <div style={floatIn(250, visible)} className="mb-3">
        <input
          type="text"
          value={style}
          onChange={(e) => setStyle(e.target.value)}
          maxLength={120}
          placeholder="Optional: describe a look (e.g. festive Diwali, minimal, premium gold)"
          className={`w-full h-12 px-4 rounded-xl text-sm outline-none border ${
            isDark ? 'bg-slate-800 text-white placeholder-slate-500 border-slate-700' : 'bg-white text-slate-900 placeholder-slate-400 border-slate-200'
          }`}
        />
      </div>
      <button
        onClick={() => make(options.length > 0)}
        disabled={busy || saving || options.length >= 4}
        className={`w-full h-12 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 active:scale-[0.98] transition-all disabled:opacity-40 ${
          isDark ? 'bg-violet-500/15 text-violet-300' : 'bg-violet-50 text-violet-700'
        }`}
      >
        <RefreshCw className="w-4 h-4" />
        {options.length === 0 ? 'Design my poster' : options.length >= 4 ? 'Pick one of your 4 designs' : 'Make another design'}
      </button>

      {error && (
        <div className={`mt-3 p-3 rounded-xl ${isDark ? 'bg-red-500/10 border border-red-500/20' : 'bg-red-50 border border-red-200'}`}>
          <p className={`text-xs ${isDark ? 'text-red-400' : 'text-red-600'}`}>{error}</p>
        </div>
      )}

      <p className={`text-[11px] mt-3 ${sub}`}>
        The poster shows only the details you entered. You can still edit everything on the next screen.
      </p>

      <div className="mt-auto pt-6 pb-8 flex gap-3">
        <button
          onClick={onBack}
          disabled={busy || saving}
          className={`flex-1 h-14 rounded-xl text-base font-semibold active:scale-[0.98] transition-all ${isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'}`}
        >
          Back
        </button>
        <button
          onClick={useSelected}
          disabled={busy || saving || (!options[selected] && !currentPosterUrl)}
          className="flex-[2] h-14 rounded-xl bg-slate-900 text-white text-base font-semibold active:scale-[0.98] transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center"
        >
          {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Use this poster'}
        </button>
      </div>
    </div>
  );
};
