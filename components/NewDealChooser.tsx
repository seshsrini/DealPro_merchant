import React from 'react';
import { Sparkles, PencilLine, X } from 'lucide-react';

// Shown when a merchant taps "New Deal": design the deal with AI, or build it by hand as before.
interface NewDealChooserProps {
  open: boolean;
  onClose: () => void;
  onChoose: (mode: 'ai' | 'manual') => void;
  theme: 'light' | 'dark';
  /** Deal of the Day uses the same chooser with its own title. */
  dotd?: boolean;
}

export const NewDealChooser: React.FC<NewDealChooserProps> = ({ open, onClose, onChoose, theme, dotd }) => {
  if (!open) return null;
  const isDark = theme === 'dark';
  return (
    <div className="fixed inset-0 z-[300] bg-black/60 flex items-end sm:items-center justify-center" onClick={onClose}>
      <div
        className={`w-full max-w-md rounded-t-3xl sm:rounded-3xl p-6 pb-8 ${isDark ? 'bg-slate-900' : 'bg-white'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-1">
          <h3 className={`text-lg font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>{dotd ? 'New Deal of the Day' : 'New Deal'}</h3>
          <button onClick={onClose} className={`w-9 h-9 rounded-xl flex items-center justify-center ${isDark ? 'hover:bg-slate-800' : 'hover:bg-slate-100'}`}>
            <X className={`w-5 h-5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`} />
          </button>
        </div>
        <p className={`text-sm mb-5 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>How would you like to create it?</p>

        <button
          onClick={() => onChoose('ai')}
          className="w-full rounded-2xl p-4 mb-3 flex items-center gap-4 text-left bg-gradient-to-br from-violet-600 to-fuchsia-600 shadow-lg shadow-violet-600/25 active:scale-[0.98] transition-all"
        >
          <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            <Sparkles className="w-6 h-6 text-white" />
          </div>
          <div className="flex-1">
            <div className="text-base font-bold text-white">Create with AI</div>
            <div className="text-xs text-violet-100">Add your photos and offer — AI designs a ready-to-post poster.</div>
          </div>
        </button>

        <button
          onClick={() => onChoose('manual')}
          className={`w-full rounded-2xl p-4 flex items-center gap-4 text-left border-2 active:scale-[0.98] transition-all ${
            isDark ? 'border-slate-700 bg-slate-800' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${isDark ? 'bg-slate-700' : 'bg-white'}`}>
            <PencilLine className={`w-6 h-6 ${isDark ? 'text-slate-200' : 'text-slate-700'}`} />
          </div>
          <div className="flex-1">
            <div className={`text-base font-bold ${isDark ? 'text-white' : 'text-slate-900'}`}>Create Manually</div>
            <div className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>Choose a template and build the deal step by step.</div>
          </div>
        </button>
      </div>
    </div>
  );
};
