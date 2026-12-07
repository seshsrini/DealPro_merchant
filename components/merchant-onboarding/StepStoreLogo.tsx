import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, CheckCircle2 } from 'lucide-react';
import { floatIn } from './floatIn';
import { useTranslation } from '../../contexts/LanguageContext';
import { merchantLogoService } from '../../services/merchantLogoService';

interface StepStoreLogoProps {
  logoUrl: string | null;
  storeName: string;
  onChange: (logoUrl: string | null) => void;
  onNext: () => void;
  onBack?: () => void;
  theme: 'light' | 'dark';
}

/**
 * Signup step right after the business name: the merchant's own logo (optional).
 * Uploads immediately through set-merchant-logo (server-side content check, Cloudinary,
 * merchant_profiles.logo_url) — the same path as Edit Profile → Business logo.
 * "Skip for now" moves on; the logo can be added later from Profile.
 */
export const StepStoreLogo: React.FC<StepStoreLogoProps> = ({ logoUrl, storeName, onChange, onNext, onBack, theme }) => {
  const { t } = useTranslation();
  const isDark = theme === 'dark';
  const fileRef = useRef<HTMLInputElement>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setVisible(true), 50);
    return () => clearTimeout(id);
  }, []);

  const initial = (storeName || '').trim().charAt(0).toUpperCase();
  const hasLogo = !!logoUrl && !broken;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!/^image\//.test(file.type)) { setError(t('m_logo_not_image')); return; }
    setBusy(true);
    try {
      const { logo_url } = await merchantLogoService.setLogo(file);
      setBroken(false);
      onChange(logo_url);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('m_save_failed'));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="flex flex-col min-h-full px-6 pt-6">
      <div style={floatIn(0, visible)} className="w-16 h-16 rounded-2xl bg-violet-500/10 flex items-center justify-center mb-6">
        <ImagePlus className="w-8 h-8 text-violet-500" />
      </div>
      <h2 style={floatIn(100, visible)} className={`text-2xl font-bold mb-2 ${isDark ? 'text-white' : 'text-slate-900'}`}>
        {t('ob_logo_title')}{' '}
        <span className={`align-middle text-xs font-semibold px-2 py-0.5 rounded-full ${isDark ? 'bg-slate-800 text-slate-400' : 'bg-slate-100 text-slate-500'}`}>
          {t('ob_logo_optional')}
        </span>
      </h2>
      <p style={floatIn(200, visible)} className={`text-sm mb-8 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
        {t('ob_logo_sub')}
      </p>

      <div style={floatIn(300, visible)} className="flex flex-col items-center">
        {/* Tap the circle or the button to choose an image */}
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          aria-label={hasLogo ? t('m_logo_change') : t('m_logo_upload')}
          className={`relative w-32 h-32 rounded-full overflow-hidden flex items-center justify-center transition-all active:scale-[0.97] ${
            hasLogo
              ? isDark ? 'ring-2 ring-emerald-500/60' : 'ring-2 ring-emerald-500/50'
              : isDark ? 'bg-slate-800 border-2 border-dashed border-slate-600' : 'bg-slate-50 border-2 border-dashed border-slate-300'
          }`}
        >
          {hasLogo ? (
            <img src={logoUrl!} alt="" className="w-full h-full object-cover" onError={() => setBroken(true)} />
          ) : initial ? (
            <span className={`text-4xl font-bold ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{initial}</span>
          ) : (
            <ImagePlus className="w-10 h-10 text-slate-400" />
          )}
          {busy && (
            <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
              <Loader2 className="w-7 h-7 text-white animate-spin" />
            </div>
          )}
        </button>

        {hasLogo && !busy && (
          <p className={`mt-3 flex items-center gap-1.5 text-xs font-semibold ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
            <CheckCircle2 className="w-4 h-4" /> {t('m_logo_saved')}
          </p>
        )}

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className={`mt-5 h-11 px-5 rounded-xl text-sm font-semibold flex items-center gap-2 active:scale-[0.98] transition-all disabled:opacity-50 ${
            isDark ? 'bg-slate-800 text-white' : 'bg-white border border-slate-200 text-slate-800'
          }`}
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
          {busy ? t('m_logo_checking') : hasLogo ? t('m_logo_change') : t('m_logo_upload')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => pick(e.target.files?.[0])}
        />

        {error && <p className="mt-3 text-xs text-center leading-snug text-red-500">{error}</p>}
        <p className={`mt-4 text-xs text-center ${isDark ? 'text-slate-500' : 'text-slate-400'}`}>{t('ob_logo_later')}</p>
      </div>

      <div style={floatIn(400, visible)} className="mt-auto pt-6 pb-safe-bottom flex gap-3">
        {onBack && (
          <button
            onClick={onBack}
            disabled={busy}
            className={`flex-1 h-14 rounded-xl text-base font-semibold active:scale-[0.98] transition-all disabled:opacity-50 ${
              isDark ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {t('ob_back')}
          </button>
        )}
        <button
          onClick={onNext}
          disabled={busy}
          className={`flex-1 h-14 rounded-xl text-base font-semibold active:scale-[0.98] transition-all disabled:opacity-40 ${
            hasLogo
              ? 'bg-slate-900 text-white'
              : isDark ? 'bg-slate-800 text-white ring-1 ring-slate-600' : 'bg-white text-slate-900 ring-1 ring-slate-300'
          }`}
        >
          {hasLogo ? t('ob_continue') : t('ob_logo_skip')}
        </button>
      </div>
    </div>
  );
};
