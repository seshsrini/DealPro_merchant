import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Printer, Download, Loader2, MapPin } from 'lucide-react';
import { PLAY_LISTING_CONSUMER, playListingWithReferral } from '../utils/appLinks';
import { POSTERS, PosterLang, posterLangForState, renderConsumerPoster } from '../utils/consumerPoster';
import { AppView, MerchantStore } from '../types';
import { supabase } from '../services/supabaseClient';
import { merchantService } from '../services/merchantService';

interface StoreQRPrintProps {
  user: any;
  setView: (view: AppView) => void;
  theme?: 'light' | 'dark';
}

/**
 * Refer Consumers: the A4 "Download DealFynd" poster for the store, in the language of the
 * store's state (Tamil / Kannada / Hindi, each with English), carrying the store's own QR and
 * referral code so customers who install from it are credited to this store.
 */
export const StoreQRPrint: React.FC<StoreQRPrintProps> = ({ user, setView, theme = 'dark' }) => {
  const isDark = theme === 'dark';
  const [referralCode, setReferralCode] = useState<string>(user.consumer_referral_code || '');
  const [stores, setStores] = useState<MerchantStore[]>([]);
  const [lang, setLang] = useState<PosterLang | null>(null);
  const [poster, setPoster] = useState<string | null>(null); // JPEG data URL, full A4 resolution
  const [error, setError] = useState<string | null>(null);
  const storeName = user.store_name || user.full_name || 'DealFynd Merchant';

  useEffect(() => {
    if (referralCode || !user.id) return;
    supabase
      .from('merchant_profiles')
      .select('consumer_referral_code')
      .eq('id', user.id)
      .single()
      .then(({ data }) => { if (data?.consumer_referral_code) setReferralCode(data.consumer_referral_code); });
  }, [user.id, referralCode]);

  // Default poster language from the store's state (first active store).
  useEffect(() => {
    const ownerId = user.staff_merchant_id || user.id;
    merchantService.getMerchantStores(ownerId)
      .then((s) => {
        const active = s.filter((st) => st.active_status !== 'disabled');
        setStores(active);
        setLang((cur) => cur ?? posterLangForState(active[0]?.state));
      })
      .catch(() => setLang((cur) => cur ?? 'hi'));
  }, [user.id]);

  // Which languages the merchant's stores call for (a chain can span states).
  const storeLangs = useMemo(() => new Set(stores.map((s) => posterLangForState(s.state))), [stores]);
  const matchedStore = useMemo(() => stores.find((s) => posterLangForState(s.state) === lang), [stores, lang]);

  useEffect(() => {
    if (!lang || !referralCode) return;
    let cancelled = false;
    setPoster(null);
    setError(null);
    renderConsumerPoster(lang, playListingWithReferral(PLAY_LISTING_CONSUMER, referralCode), referralCode)
      .then((c) => { if (!cancelled) setPoster(c.toDataURL('image/jpeg', 0.92)); })
      .catch((e) => { if (!cancelled) setError(e?.message || 'Could not build the poster.'); });
    return () => { cancelled = true; };
  }, [lang, referralCode]);

  const handlePrint = () => {
    if (!poster) return;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html><head><title>DealFynd poster - ${storeName}</title>
      <style>@page{size:A4 portrait;margin:0}*{margin:0;padding:0}html,body{width:210mm;height:297mm;background:#fff}
      img{display:block;width:210mm;height:297mm;object-fit:contain}</style></head>
      <body><img src="${poster}" onload="setTimeout(function(){window.print()},300)"/></body></html>`);
    w.document.close();
  };

  const handleDownload = () => {
    if (!poster || !lang) return;
    const a = document.createElement('a');
    a.download = `DealFynd-Poster-${POSTERS[lang].label}-${referralCode}.jpg`;
    a.href = poster;
    a.click();
  };

  const chip = (l: PosterLang) => {
    const on = l === lang;
    return (
      <button
        key={l}
        onClick={() => setLang(l)}
        className={`flex-1 h-10 rounded-xl text-xs font-semibold border transition-all ${
          on
            ? 'bg-amber-400 border-amber-400 text-slate-900'
            : isDark ? 'bg-slate-900 border-slate-800 text-slate-300' : 'bg-white border-slate-200 text-slate-700'
        }`}
      >
        {POSTERS[l].label} + English{storeLangs.has(l) && !on ? ' •' : ''}
      </button>
    );
  };

  return (
    <div className={`min-h-screen pb-32 ${isDark ? 'bg-slate-950' : 'bg-slate-50'}`}>
      <div className={`flex items-center gap-3 px-5 pt-5 pb-4 ${isDark ? 'bg-slate-950' : 'bg-white'}`}>
        <button
          onClick={() => setView('profile')}
          className={`w-9 h-9 rounded-xl flex items-center justify-center ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}
        >
          <ArrowLeft className={`w-4 h-4 ${isDark ? 'text-white' : 'text-slate-900'}`} />
        </button>
        <h1 className={`text-lg font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>Refer Consumers</h1>
      </div>

      <div className="px-5 mt-2 space-y-4">
        <p className={`text-xs leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
          Print this A4 poster and put it up at your entrance or billing counter. The QR code is your store's own:
          customers who scan it and sign up on DealFynd are linked to your store.
        </p>

        {/* Language */}
        <div className="flex gap-2">{(['ta', 'kn', 'hi'] as PosterLang[]).map(chip)}</div>
        {matchedStore && (
          <p className={`flex items-center gap-1.5 text-[11px] ${isDark ? 'text-slate-500' : 'text-slate-500'}`}>
            <MapPin className="w-3.5 h-3.5" />
            Matched to your store in {[matchedStore.city, matchedStore.state].filter(Boolean).join(', ')}
          </p>
        )}

        {/* Poster preview */}
        <div className={`rounded-2xl border overflow-hidden ${isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'}`}>
          {poster ? (
            <img src={poster} alt="DealFynd poster" className="block w-full h-auto" />
          ) : (
            <div className="aspect-[210/297] flex flex-col items-center justify-center gap-2">
              {error ? (
                <p className="text-xs text-rose-500 px-6 text-center">{error}</p>
              ) : (
                <>
                  <Loader2 className={`w-6 h-6 animate-spin ${isDark ? 'text-slate-500' : 'text-slate-400'}`} />
                  <p className={`text-xs ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>
                    {referralCode ? 'Preparing your poster…' : 'Loading your referral code…'}
                  </p>
                </>
              )}
            </div>
          )}
        </div>

        {referralCode && (
          <p className={`text-center text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            Your referral code: <span className={`font-mono font-extrabold tracking-[0.2em] ${isDark ? 'text-white' : 'text-slate-900'}`}>{referralCode}</span>
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={handlePrint}
            disabled={!poster}
            className="flex items-center justify-center gap-2 h-12 rounded-xl bg-blue-500 text-white text-sm font-semibold active:scale-[0.97] transition-all disabled:opacity-50"
          >
            <Printer className="w-4 h-4" />
            Print poster
          </button>
          <button
            onClick={handleDownload}
            disabled={!poster}
            className={`flex items-center justify-center gap-2 h-12 rounded-xl text-sm font-semibold active:scale-[0.97] transition-all border disabled:opacity-50 ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <Download className="w-4 h-4" />
            Save image
          </button>
        </div>

        <div className={`rounded-2xl border p-4 ${isDark ? 'bg-slate-900/50 border-slate-800' : 'bg-white border-slate-200'}`}>
          <h3 className={`text-xs font-bold mb-3 ${isDark ? 'text-white' : 'text-slate-900'}`}>How it works</h3>
          <div className="space-y-2.5">
            {[
              'Print the poster (A4) and put it up at your store entrance or billing counter',
              'Customers scan the big QR code with their phone camera',
              'They download the DealFynd app and sign up with your code',
              'They see your offers on their phone, and you get credit for every customer who joins',
            ].map((step, i) => (
              <div key={i} className="flex items-start gap-2.5">
                <span className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold ${
                  isDark ? 'bg-blue-500/10 text-blue-400' : 'bg-blue-50 text-blue-600'
                }`}>
                  {i + 1}
                </span>
                <p className={`text-[11px] leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{step}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
