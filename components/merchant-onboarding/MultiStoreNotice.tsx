import React, { useEffect, useState } from 'react';
import { Store, BadgeCheck } from 'lucide-react';
import { useTranslation } from '../../contexts/LanguageContext';
import { welcomeBack } from '../WelcomeCarousel';

interface MultiStoreNoticeProps {
  theme: 'light' | 'dark';
  onOk: () => void;
}

/**
 * Shown once when a new merchant reaches the store-address step: stores that share one
 * GST / Udyam / other registration all go under this one account, so there's no need to
 * sign up again per store. Must be acknowledged (OK) before continuing.
 */
export const MultiStoreNotice: React.FC<MultiStoreNoticeProps> = ({ theme, onOk }) => {
  const { t } = useTranslation();
  const isDark = theme === 'dark';
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    // Android back acknowledges it too (App's backButton listener checks this first).
    welcomeBack.handler = onOk;
    return () => { cancelAnimationFrame(id); if (welcomeBack.handler === onOk) welcomeBack.handler = null; };
  }, [onOk]);

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center px-6" role="dialog" aria-modal="true" aria-labelledby="multistore-title">
      <div className={`absolute inset-0 bg-slate-950/60 backdrop-blur-[2px] transition-opacity duration-300 ${shown ? 'opacity-100' : 'opacity-0'}`} />
      <div
        className={`relative w-full max-w-[340px] rounded-3xl p-6 text-center shadow-2xl transition-all duration-300 ${
          shown ? 'opacity-100 translate-y-0 scale-100' : 'opacity-0 translate-y-4 scale-95'
        } ${isDark ? 'bg-slate-900 ring-1 ring-white/10' : 'bg-white'}`}
      >
        {/* Three stores under one registration badge */}
        <div className="mx-auto mb-4 flex items-end justify-center gap-1.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className={`flex items-center justify-center rounded-xl ${i === 1 ? 'h-12 w-12 bg-violet-500/15' : 'h-10 w-10 bg-amber-400/15'}`}
            >
              <Store className={i === 1 ? 'h-6 w-6 text-violet-500' : 'h-5 w-5 text-amber-500'} />
            </div>
          ))}
        </div>
        <div className={`mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold ${
          isDark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700'
        }`}>
          <BadgeCheck className="h-3.5 w-3.5" /> GST · Udyam · FSSAI
        </div>

        <h2 id="multistore-title" className={`text-lg font-bold leading-snug ${isDark ? 'text-white' : 'text-slate-900'}`}>
          {t('ob_multistore_title')}
        </h2>
        <p className={`mt-2 text-sm leading-relaxed ${isDark ? 'text-slate-400' : 'text-slate-600'}`}>
          {t('ob_multistore_body')}
        </p>

        <button
          type="button"
          onClick={onOk}
          className={`mt-6 h-12 w-full rounded-xl text-base font-semibold text-white outline-none transition-all active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-violet-400 ${
            isDark ? 'bg-violet-600' : 'bg-slate-900'
          }`}
        >
          {t('ob_multistore_ok')}
        </button>
      </div>
    </div>
  );
};
