import { useEffect, useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { event, next } from './auditExample.json';

// Match the server's v2 canonical serialization, including nested details.
async function digest(title: string) {
  const payload = JSON.stringify({ ...event, details: { ...event.details, title } }, (_, item) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
      : item);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function AuditExample() {
  const ta = useLanguage().language === 'ta';
  const [title, setTitle] = useState(event.details.title);
  const [hash, setHash] = useState('');
  useEffect(() => {
    let active = true;
    digest(title).then(value => { if (active) setHash(value); })
      .catch(() => { if (active) setHash('error'); });
    return () => { active = false; };
  }, [title]);
  function edit(value: string) {
    if (value === title) return;
    setHash('');
    setTitle(value);
  }
  const valid = hash === next.prevHash;
  return (
    <details className="max-w-xl mx-auto rounded-2xl border border-sky-300/30 bg-slate-950/35 text-sm">
      <summary className="cursor-pointer p-4 font-semibold text-sky-100">
        {ta ? 'மாதிரி புகாரை மாற்றி மோசடியைக் கண்டறியுங்கள்' : 'Try the audit demo · Edit a sample report'}
      </summary>
      <div className="px-5 pb-5 text-left space-y-3">
        <p className="text-slate-300">{ta ? 'இது உங்கள் உலாவியில் மட்டும் இயங்கும். உண்மையான புகார்கள் மாறாது.' : 'This runs in your browser. Your edits never change live records.'}</p>
        <label className="block font-semibold">
          {ta ? '1 · புகாரின் தலைப்பு' : '1 · Original report title'}
          <input className="mt-2 w-full rounded-lg p-2 bg-white text-slate-900" maxLength={100}
            value={title} onChange={e => edit(e.target.value)} />
        </label>
        <div className="flex gap-4 text-sky-200">
          <button className="underline" onClick={() => edit('Broken traffic signal')}>{ta ? 'தலைப்பை மாற்று' : 'Change title'}</button>
          <button className="underline" onClick={() => edit(event.details.title)}>{ta ? 'மீட்டமை' : 'Restore original'}</button>
        </div>
        <p>{ta ? 'தற்போதைய ஹாஷ்' : 'Recomputed SHA-256'} <code className="break-all text-xs">{hash === 'error' ? '—' : hash}</code></p>
        <p>{ta ? '2 · அடுத்த பதிவில் உள்ள முந்தைய ஹாஷ்' : '2 · Fingerprint saved when work began'} <code className="break-all text-xs">{next.prevHash}</code></p>
        <p role="status" className={valid ? 'text-emerald-300' : 'text-amber-200'}>
          {!hash ? '…' : hash === 'error' ? (ta ? 'சரிபார்க்க இயலவில்லை' : 'Verification unavailable in this browser')
            : valid ? (ta ? 'ஹாஷ்கள் பொருந்துகின்றன. பதிவு மாறவில்லை.' : 'Match · The original report is intact.')
              : (ta ? 'மாற்றம் கண்டறியப்பட்டது. ஹாஷ்கள் பொருந்தவில்லை.' : 'Change detected · The two fingerprints differ.')}
        </p>
      </div>
    </details>
  );
}
