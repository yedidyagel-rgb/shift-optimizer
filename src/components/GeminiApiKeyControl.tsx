import React, { useState } from 'react';
import { Check, KeyRound, X } from 'lucide-react';
import {
  getEffectiveGeminiApiKey,
  hasEnvGeminiApiKey,
  saveGeminiApiKey,
} from '../services/geminiService';

export const GeminiApiKeyControl: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [keyInput, setKeyInput] = useState(() => getEffectiveGeminiApiKey());
  const [hasKey, setHasKey] = useState(() => Boolean(getEffectiveGeminiApiKey()));
  const [savedNotice, setSavedNotice] = useState(false);
  const envConfigured = hasEnvGeminiApiKey();

  const handleSaveKey = (e: React.FormEvent) => {
    e.preventDefault();
    saveGeminiApiKey(keyInput);
    setHasKey(Boolean(getEffectiveGeminiApiKey()));
    setSavedNotice(true);
    window.setTimeout(() => {
      setSavedNotice(false);
      setOpen(false);
    }, 900);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setKeyInput(getEffectiveGeminiApiKey());
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
          hasKey
            ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
            : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
        }`}
        title="Configure Gemini API key for live gemini-2.5-flash parsing"
      >
        <KeyRound className="h-3.5 w-3.5" />
        <span>{hasKey ? 'Gemini Ready' : 'Set API Key'}</span>
      </button>

      {open && (
        <div className="absolute right-0 z-20 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">
              Gemini API Key (gemini-2.5-flash)
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Close API key panel"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mb-2.5 text-[11px] leading-relaxed text-slate-500">
            {envConfigured
              ? 'An API key is already provided by the environment. You may optionally override it below.'
              : 'Enter your Gemini API key (stored locally in your browser) or set VITE_GEMINI_API_KEY in .env.'}
          </p>
          <form onSubmit={handleSaveKey} className="space-y-2">
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="AIza..."
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <div className="flex items-center justify-between gap-2">
              {keyInput && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyInput('');
                    saveGeminiApiKey('');
                    setHasKey(Boolean(getEffectiveGeminiApiKey()));
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-red-600"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                className="ml-auto inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                {savedNotice ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Saved</span>
                  </>
                ) : (
                  <span>Save Key</span>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
