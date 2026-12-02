import React, { useCallback, useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { AppUpdate, AppUpdateAvailability } from '@capawesome/capacitor-app-update';
import { supabase } from '../services/supabaseClient';
import { useTranslation } from '../contexts/LanguageContext';

/**
 * Force / suggest app updates. Reads this app's row in public.app_versions
 * (supabase/migrations/app_versions_force_update.sql) at start-up and on every
 * return to the foreground, and compares it with the installed versionCode:
 *   below min_version_code    -> blocking "Update required" screen
 *   below latest_version_code -> dismissible "Update available" prompt
 * "Update now" uses Google Play's in-app update screen (downloads and installs
 * without leaving the app), falling back to the Play Store listing.
 * Android only; a failed check never blocks the app.
 */
const APP_KEY = 'merchant';

type Copy = { title: string; body: string; now: string; availTitle: string; availBody: string; later: string };
const COPY: Record<string, Copy> = {
  en: { title: 'Update required', body: 'A new version is available. Please update to keep using the app.', now: 'Update now', availTitle: 'Update available', availBody: 'A new version is available with improvements and fixes.', later: 'Later' },
  hi: { title: 'अपडेट ज़रूरी है', body: 'नया संस्करण उपलब्ध है। ऐप का उपयोग जारी रखने के लिए कृपया अपडेट करें।', now: 'अभी अपडेट करें', availTitle: 'अपडेट उपलब्ध है', availBody: 'सुधारों के साथ नया संस्करण उपलब्ध है।', later: 'बाद में' },
  kn: { title: 'ಅಪ್‌ಡೇಟ್ ಅಗತ್ಯವಿದೆ', body: 'ಹೊಸ ಆವೃತ್ತಿ ಲಭ್ಯವಿದೆ. ಆ್ಯಪ್ ಬಳಸುವುದನ್ನು ಮುಂದುವರಿಸಲು ದಯವಿಟ್ಟು ಅಪ್‌ಡೇಟ್ ಮಾಡಿ.', now: 'ಈಗ ಅಪ್‌ಡೇಟ್ ಮಾಡಿ', availTitle: 'ಅಪ್‌ಡೇಟ್ ಲಭ್ಯವಿದೆ', availBody: 'ಸುಧಾರಣೆಗಳೊಂದಿಗೆ ಹೊಸ ಆವೃತ್ತಿ ಲಭ್ಯವಿದೆ.', later: 'ನಂತರ' },
  ta: { title: 'புதுப்பிப்பு தேவை', body: 'புதிய பதிப்பு கிடைக்கிறது. ஆப்பைத் தொடர்ந்து பயன்படுத்த தயவுசெய்து புதுப்பிக்கவும்.', now: 'இப்போது புதுப்பி', availTitle: 'புதுப்பிப்பு கிடைக்கிறது', availBody: 'மேம்பாடுகளுடன் புதிய பதிப்பு கிடைக்கிறது.', later: 'பிறகு' },
  te: { title: 'అప్‌డేట్ అవసరం', body: 'కొత్త వెర్షన్ అందుబాటులో ఉంది. యాప్‌ను ఉపయోగించడం కొనసాగించడానికి దయచేసి అప్‌డేట్ చేయండి.', now: 'ఇప్పుడే అప్‌డేట్ చేయండి', availTitle: 'అప్‌డేట్ అందుబాటులో ఉంది', availBody: 'మెరుగుదలలతో కొత్త వెర్షన్ అందుబాటులో ఉంది.', later: 'తర్వాత' },
  ml: { title: 'അപ്ഡേറ്റ് ആവശ്യമാണ്', body: 'പുതിയ പതിപ്പ് ലഭ്യമാണ്. ആപ്പ് തുടർന്നും ഉപയോഗിക്കാൻ ദയവായി അപ്ഡേറ്റ് ചെയ്യുക.', now: 'ഇപ്പോൾ അപ്ഡേറ്റ് ചെയ്യുക', availTitle: 'അപ്ഡേറ്റ് ലഭ്യമാണ്', availBody: 'മെച്ചപ്പെടുത്തലുകളോടെ പുതിയ പതിപ്പ് ലഭ്യമാണ്.', later: 'പിന്നീട്' },
  bn: { title: 'আপডেট প্রয়োজন', body: 'নতুন সংস্করণ উপলব্ধ। অ্যাপটি ব্যবহার চালিয়ে যেতে অনুগ্রহ করে আপডেট করুন।', now: 'এখনই আপডেট করুন', availTitle: 'আপডেট উপলব্ধ', availBody: 'উন্নতিসহ নতুন সংস্করণ উপলব্ধ।', later: 'পরে' },
  mr: { title: 'अपडेट आवश्यक आहे', body: 'नवीन आवृत्ती उपलब्ध आहे. ॲप वापरणे सुरू ठेवण्यासाठी कृपया अपडेट करा.', now: 'आता अपडेट करा', availTitle: 'अपडेट उपलब्ध आहे', availBody: 'सुधारणांसह नवीन आवृत्ती उपलब्ध आहे.', later: 'नंतर' },
  gu: { title: 'અપડેટ જરૂરી છે', body: 'નવું વર્ઝન ઉપલબ્ધ છે. એપ વાપરવાનું ચાલુ રાખવા કૃપા કરીને અપડેટ કરો.', now: 'હમણાં અપડેટ કરો', availTitle: 'અપડેટ ઉપલબ્ધ છે', availBody: 'સુધારાઓ સાથે નવું વર્ઝન ઉપલબ્ધ છે.', later: 'પછી' },
};

type Mode = 'none' | 'required' | 'available';

export const UpdateGate: React.FC = () => {
  const { locale } = useTranslation();
  const c = COPY[String(locale)] ?? COPY.en;
  const [mode, setMode] = useState<Mode>('none');
  const [latest, setLatest] = useState(0);
  const [busy, setBusy] = useState(false);

  const check = useCallback(async () => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
    try {
      const current = Number((await App.getInfo()).build);
      if (!current) return;
      const { data, error } = await supabase
        .from('app_versions')
        .select('min_version_code, latest_version_code')
        .eq('app', APP_KEY)
        .maybeSingle();
      if (error || !data) return;
      const min = Number(data.min_version_code) || 0;
      const newest = Number(data.latest_version_code) || 0;
      setLatest(newest);
      if (current < min) setMode('required');
      else if (current < newest && sessionStorage.getItem(`upd_later_${newest}`) !== '1') setMode('available');
      else setMode('none');
    } catch {
      /* offline or unreachable: never block the app on a failed check */
    }
  }, []);

  useEffect(() => {
    check();
    const handle = App.addListener('resume', () => { check(); });
    return () => { handle.then((h) => h.remove()).catch(() => {}); };
  }, [check]);

  const update = async () => {
    setBusy(true);
    try {
      const info = await AppUpdate.getAppUpdateInfo();
      const ready =
        info.updateAvailability === AppUpdateAvailability.UPDATE_IN_PROGRESS ||
        (info.updateAvailability === AppUpdateAvailability.UPDATE_AVAILABLE && info.immediateUpdateAllowed);
      if (ready) await AppUpdate.performImmediateUpdate();
      else await AppUpdate.openAppStore();
    } catch {
      try { await AppUpdate.openAppStore(); } catch { /* nothing else to try */ }
    } finally {
      setBusy(false);
    }
  };

  const later = () => {
    sessionStorage.setItem(`upd_later_${latest}`, '1');
    setMode('none');
  };

  if (mode === 'none') return null;
  const required = mode === 'required';

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/60 p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-gate-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-yellow-100 text-3xl" aria-hidden="true">⬆️</div>
        <h2 id="update-gate-title" className="mb-2 text-lg font-bold text-slate-900">{required ? c.title : c.availTitle}</h2>
        <p className="mb-6 text-sm leading-relaxed text-slate-600">{required ? c.body : c.availBody}</p>
        <button
          type="button"
          onClick={update}
          disabled={busy}
          className="w-full rounded-xl bg-slate-900 py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          {c.now}
        </button>
        {!required && (
          <button type="button" onClick={later} className="mt-3 w-full py-2 text-sm font-medium text-slate-500">
            {c.later}
          </button>
        )}
      </div>
    </div>
  );
};
