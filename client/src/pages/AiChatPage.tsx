import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';
import type { ChatIntakeResponse, IssueCategory } from '../types';
import {
  Sparkles,
  Send,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
} from 'lucide-react';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export const AiChatPage: React.FC = () => {
  const { user } = useAuth();
  const { t, language, setLanguage } = useLanguage();
  const navigate = useNavigate();
  const { state } = useLocation();

  const saved = state?.chatDraft;
  const [connection, setConnection] = useState<'loading' | 'ready' | 'local' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  React.useEffect(() => {
    const controller = new AbortController();
    api.get<{ gemini: boolean }>('/chat/capabilities', { signal: controller.signal })
      .then(response => {
        if (!controller.signal.aborted) setConnection(response.data?.gemini ? 'ready' : 'local');
      })
      .catch(() => {
        if (!controller.signal.aborted) setConnection('error');
      });
    return () => controller.abort();
  }, [attempt]);
  const [useModel, setUseModel] = useState(false);
  const [mode, setMode] = useState<'local' | 'fallback' | 'gemini'>('local');
  const tamil = language === 'ta';
  const say = (en: string, ta: string) => tamil ? ta : en;
  const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID());
  const log = React.useRef<HTMLDivElement>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(saved?.messages ?? [
    {
      role: 'assistant',
      content:
        'Describe one civic problem and where it happened. Try “A water pipe burst near Central Station.” I can suggest a category and priority. You can edit the report before posting.',
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [intakeResult, setIntakeResult] = useState<ChatIntakeResponse | null>(saved?.intakeResult ?? null);
  const [error, setError] = useState<string | null>(null);

  // Editable draft state
  const [draftTitle, setDraftTitle] = useState(saved?.draftTitle ?? '');
  const [draftDesc, setDraftDesc] = useState(saved?.draftDesc ?? '');
  const [draftCategory, setDraftCategory] = useState<IssueCategory>(saved?.draftCategory ?? 'road_damage');
  const [draftLocation, setDraftLocation] = useState(saved?.draftLocation ?? '');
  const [isSubmittingOfficial, setIsSubmittingOfficial] = useState(false);

  React.useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, isLoading]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading || !inputText.trim()) return;

    const userMsg: ChatMessage = { role: 'user', content: inputText.trim() };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInputText('');
    setIsLoading(true);
    setError(null);

    try {
      const res = await api.post<{
        reply: string;
        mode: 'local' | 'fallback' | 'gemini';
        report: ChatIntakeResponse | null;
      }>('/chat/conversation', {
        messages: nextMessages.slice(1).slice(-11),
        language: /[\u0b80-\u0bff]/.test(userMsg.content) ? 'ta' : language,
        description: draftDesc.trim(),
        useModel,
      });
      if (!res.data) throw new Error('No response from the assistant.');
      const { reply, report, mode } = res.data;
      setMode(mode);
      if (/[\u0b80-\u0bff]/.test(userMsg.content)) setLanguage('ta');
      setMessages([...nextMessages, { role: 'assistant', content: reply }]);
      if (report) {
        setIntakeResult(report);
        if (!intakeResult || draftTitle === intakeResult.draftReport.title) setDraftTitle(report.draftReport.title);
        setDraftDesc(report.draftReport.description);
        if (!intakeResult || draftCategory === intakeResult.draftReport.suggestedCategory) {
          setDraftCategory(report.draftReport.suggestedCategory);
        }
      }
    } catch (err: any) {
      setMessages(messages);
      setInputText(userMsg.content);
      setError(err.message || 'Chat intake service could not be reached.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmAndSubmit = async () => {
    if (!user) {
      navigate('/login', { state: { chatDraft: { messages, intakeResult, draftTitle, draftDesc, draftCategory, draftLocation } } });
      return;
    }
    if (draftTitle.trim().length < 5 || draftDesc.trim().length < 10) {
      setError('Use at least 5 characters for the title and 10 for the description.');
      return;
    }

    setIsSubmittingOfficial(true);
    setError(null);
    try {
      const payload = {
        submissionId,
        title: draftTitle.trim(),
        description: draftDesc.trim(),
        category: draftCategory,
        priority: intakeResult?.draftReport.suggestedPriority || 'medium',
        locationText: draftLocation.trim() || undefined,
        isPublic: true,
      };

      const res = await api.post<{ issue: { id: string; trackingId: string } }>('/issues', payload);
      if (res.data?.issue?.id) {
        navigate(`/issues/${res.data.issue.id}`, { replace: true });
      }
    } catch (err: any) {
      setError(err.message || 'Failed to submit report. Please review fields.');
    } finally {
      setIsSubmittingOfficial(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-indigo-600" />
            {t.navChat}
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {say('Draft a public report. Leave out private details.', 'பொதுப் புகாரில் தனிப்பட்ட தகவல்களைத் தவிர்க்கவும்.')}
          </p>
        </div>
        <div className="inline-flex items-center px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-semibold">
          {mode === 'gemini' ? 'Gemini' : say('Local text classifier', 'உள்ளூர் வகைப்படுத்தி')}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <div className="flex rounded-xl border border-slate-300 p-1 bg-white">
          {(['en', 'ta'] as const).map(lang => (
            <button key={lang} type="button" aria-pressed={language === lang}
              className={`rounded-lg px-3 py-2 font-medium ${language === lang ? 'bg-indigo-600 text-white' : 'text-slate-700'}`}
              onClick={() => setLanguage(lang)}>{lang === 'ta' ? 'தமிழ்' : 'English'}</button>
          ))}
        </div>
        {connection === 'loading' && (
          <span role="status" className="text-slate-600">
            {say('Connecting to the assistant. The first visit may take a minute.', 'இணைக்கிறது. முதல் முறை ஒரு நிமிடம் ஆகலாம்.')}
          </span>
        )}
        {connection === 'error' && (
          <button type="button" className="text-indigo-700 underline" onClick={() => {
            setConnection('loading');
            setAttempt(value => value + 1);
          }}>{say('Retry assistant connection', 'மீண்டும் இணைக்கவும்')}</button>
        )}
        {connection === 'ready' && <label className="flex items-center gap-2 text-slate-700">
          <input type="checkbox" checked={useModel} disabled={isLoading}
            onChange={event => { setUseModel(event.target.checked); setMode('local'); }} />
          {say('Use Gemini for replies', 'Gemini மூலம் பதில் பெறவும்')}
        </label>}
        <Link to="/track" className="text-indigo-700 underline">{say('Track a report', 'புகாரின் நிலை')}</Link>
      </div>
      {useModel && <p className="text-xs text-slate-600" role="status">
        {mode === 'fallback'
          ? say('Gemini is unavailable. Local guidance is active.', 'Gemini கிடைக்கவில்லை. உள்ளூர் வழிகாட்டல் செயல்படுகிறது.')
          : say('Recent chat messages may be sent to Google and used to improve its services. Omit private details.',
            'சமீபத்திய செய்திகள் Google சேவைகளை மேம்படுத்தப் பயன்படுத்தப்படலாம். தனிப்பட்ட தகவல்களைப் பகிர வேண்டாம்.')}
      </p>}
      {messages.length > 1 && (
        <button type="button" className="text-sm font-semibold text-indigo-700" disabled={isLoading || isSubmittingOfficial}
          onClick={() => {
            setMessages(messages.slice(0, 1));
            setMode('local');
            setUseModel(false);
            setIntakeResult(null);
            setDraftTitle('');
            setDraftDesc('');
            setDraftLocation('');
            setInputText('');
            setError(null);
            setSubmissionId(crypto.randomUUID());
            navigate('/chat', { replace: true });
          }}>{say('Start a new report', 'புதிய உரையாடல்')}</button>
      )}
      {error && !intakeResult && (
        <div role="alert" className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
          {error}
        </div>
      )}

      {/* Main Chat Conversation Container */}
      <div className="civic-card-3d rounded-2xl border border-slate-200 overflow-hidden flex flex-col h-[clamp(330px,48vh,540px)]">
        {/* Messages Scroll Area */}
        <div ref={log} role="log" className="flex-1 p-4 sm:p-6 overflow-y-auto space-y-4 bg-slate-50/50">
          {messages.map((msg, index) => (
            <div
              key={index}
              className={`flex items-start gap-3 ${
                msg.role === 'user' ? 'justify-end' : 'justify-start'
              }`}
            >
              {msg.role === 'assistant' && (
                <div className="w-8 h-8 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <Sparkles className="w-4 h-4" />
                </div>
              )}
              <div
                className={`whitespace-pre-wrap min-w-0 break-words max-w-xl rounded-2xl p-4 text-xs sm:text-sm leading-relaxed shadow-sm ${
                  msg.role === 'user'
                    ? 'bg-blue-600 text-white rounded-tr-none'
                    : 'bg-white text-slate-800 border border-slate-200 rounded-tl-none'
                }`}
              >
                {index === 0 ? say(msg.content, 'வணக்கம்! உங்கள் பகுதியில் என்ன பிரச்சினை? புகாரை உருவாக்கவும் அதன் நிலையை அறியவும் உதவுகிறேன்.') : msg.content}
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex items-center gap-2 text-xs text-slate-400 italic">
              <Sparkles className="w-3.5 h-3.5 animate-spin text-indigo-500" />
              <span>{say('Preparing a reply…', 'பதில் தயாராகிறது…')}</span>
            </div>
          )}
        </div>

        {/* Input Form */}
        <form onSubmit={handleSendMessage} className="p-3 bg-white border-t border-slate-200 flex items-center gap-2">
          <input
            type="text"
            value={inputText}
            aria-label="Describe a civic issue"
            maxLength={2000}
            disabled={isLoading || isSubmittingOfficial}
            onChange={(e) => setInputText(e.target.value)}
            placeholder={say('Describe a civic issue or ask a question', 'உங்கள் கேள்வியை எழுதுங்கள்')}
            className="min-w-0 flex-1 px-4 py-2.5 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          <button
            type="submit"
            disabled={isLoading || isSubmittingOfficial || !inputText.trim()}
            className="inline-flex items-center px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-50 transition"
          >
            <Send className="w-4 h-4 mr-1.5" />
            {say('Send', 'அனுப்பு')}
          </button>
        </form>
      </div>

      {/* AI Draft Proposal & Confirmation Panel */}
      {intakeResult && (
        <div className="civic-card-3d p-6 sm:p-8 rounded-2xl border border-indigo-200 bg-white space-y-6 animate-in fade-in slide-in-from-bottom-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div className="flex items-center space-x-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <h3 className="text-base font-bold text-slate-900">
                {say('Review your draft', 'வரைவைச் சரிபார்க்கவும்')}
              </h3>
            </div>
            <span className="text-[11px] font-semibold uppercase px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
              {say('Unpublished', 'வெளியிடப்படவில்லை')}
            </span>
          </div>

          {/* Potential duplicates banner */}
          {intakeResult.potentialDuplicates.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="flex items-center text-xs font-bold text-amber-900">
                <AlertTriangle className="w-4 h-4 mr-1.5 text-amber-600" />
                Similar Existing Reports Detected
              </div>
              <p className="text-xs text-amber-800">
                These public reports share terms with your description. Check them first to avoid duplicate submissions:
              </p>
              <div className="space-y-1">
                {intakeResult.potentialDuplicates.map((dup) => (
                  <Link
                    key={dup.id}
                    to={`/issues/${dup.id}`}
                    className="block text-xs font-semibold text-blue-700 hover:underline"
                  >
                    • [{dup.trackingId}] {dup.title} ({dup.status})
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Priority explanation notice */}
          <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-xs text-indigo-950 space-y-1">
            <span className="font-bold">
              {say('Suggested priority', 'பரிந்துரைக்கப்பட்ட முன்னுரிமை')} · {tamil
                ? { low: 'குறைவு', medium: 'நடுத்தரம்', high: 'அதிகம்', critical: 'அவசரம்' }[intakeResult.draftReport.suggestedPriority]
                : intakeResult.draftReport.suggestedPriority.toUpperCase()}
            </span>
            <p className="text-indigo-800 leading-relaxed">
              {intakeResult.draftReport.priorityExplanation}
            </p>
          </div>

          {/* Editable Fields */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                {say('Proposed Title', 'தலைப்பு')}
              </label>
              <input
                type="text"
                aria-label="Report title" maxLength={255} value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  Category
                </label>
                <select
                  aria-label="Category" value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value as IssueCategory)}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                >
                  <option value="road_damage">{t.catRoadDamage}</option>
                  <option value="water_supply">{t.catWaterSupply}</option>
                  <option value="drainage">{t.catDrainage}</option>
                  <option value="waste_management">{t.catWasteManagement}</option>
                  <option value="street_lights">{t.catStreetLights}</option>
                  <option value="unsafe_construction">{t.catUnsafeConstruction}</option>
                  <option value="corruption">{t.catCorruption}</option>
                  <option value="noise">{say('Noise', 'சத்தம்')}</option>
                  <option value="encroachment">{say('Encroachment', 'ஆக்கிரமிப்பு')}</option>
                  <option value="education">{say('Education', 'கல்வி')}</option>
                  <option value="healthcare">{say('Healthcare', 'சுகாதாரம்')}</option>
                  <option value="environment">{say('Environment', 'சுற்றுச்சூழல்')}</option>
                  <option value="transport">{say('Transport', 'போக்குவரத்து')}</option>
                  <option value="public_facilities">{say('Public facilities', 'பொது வசதிகள்')}</option>
                  <option value="other">{t.catOther}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                  {say('Location / Landmark', 'இடம் / அடையாளம்')}
                </label>
                <input
                  type="text"
                  aria-label="Landmark" maxLength={500} value={draftLocation}
                  onChange={(e) => setDraftLocation(e.target.value)}
                  placeholder={say('Specify street or landmark name', 'தெரு அல்லது அடையாளம்')}
                  className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1">
                {say('Description', 'விவரம்')}
              </label>
              <textarea
                rows={3}
                aria-label="Report description" maxLength={2000} value={draftDesc}
                onChange={(e) => setDraftDesc(e.target.value)}
                className="w-full p-3 text-sm rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Legal / Ethics Disclaimer */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-500 italic">
            {intakeResult.isAiFallback ? 'Category uncertain. Select the closest match above. ' : null}
            {t.aiDisclaimer}
          </div>

          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          {/* Final Submit Action */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <Link to="/report" className="text-xs font-semibold text-slate-600 hover:underline">
              {say('Switch to Standard Manual Form', 'சாதாரண புகார் படிவம்')}
            </Link>

            <button
              type="button"
              disabled={isSubmittingOfficial || isLoading}
              onClick={handleConfirmAndSubmit}
              className="inline-flex items-center px-6 py-2.5 rounded-xl bg-indigo-600 text-white font-semibold text-xs hover:bg-indigo-700 disabled:opacity-50 transition"
            >
              {isSubmittingOfficial ? 'Publishing Report...' : user ? say('Confirm and publish report', 'உறுதி செய்து வெளியிடவும்') : say('Sign in to continue', 'தொடர உள்நுழையவும்')}
              <ArrowRight className="w-4 h-4 ml-1.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
