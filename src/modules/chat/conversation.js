const { processIntakeConversation } = require('./chat.service');

function localAnswer(text, tamil, draft) {
  const say = (en, ta) => tamil ? ta : en;
  if (/^(hello|hi|hey|வணக்கம்|vanakkam)[!.?\s]*$/i.test(text)) {
    return say('Hello! What happened in your neighbourhood? You can also ask how to track a report.',
      'வணக்கம்! உங்கள் பகுதியில் என்ன பிரச்சினை? புகாரின் நிலையை எப்படிப் பார்ப்பது என்றும் கேட்கலாம்.');
  }
  if (/\b(track|status|tracking)\b|நிலை|கண்காணி/i.test(text)) {
    return say('Open Track and enter the ISS number from your confirmation. If you signed in, check your dashboard too.',
      'புகாரின் நிலையைப் பார்க்க, கண்காணிப்பு பக்கத்தில் உங்கள் ISS எண்ணை உள்ளிடுங்கள். உங்கள் கணக்கிலும் பார்க்கலாம்.');
  }
  if (/(?:\b(photo|evidence|attach|upload)\b|படம்|புகைப்பட|ஆதாரம்)/i.test(text) && /[?？]|how|can|எப்படி/i.test(text)) {
    return say('Use the manual report form to attach a photo. Include a landmark and avoid faces and personal details.',
      'புகைப்படத்தைச் சேர்க்க சாதாரண புகார் படிவத்தைப் பயன்படுத்துங்கள். அருகிலுள்ள அடையாளத்தைக் குறிப்பிடுங்கள். தனிப்பட்ட தகவல்களைத் தவிர்க்கவும்.');
  }
  if (/\b(why|priority)\b|ஏன்|முன்னுரிமை/i.test(text) && draft) {
    return draft.priorityExplanation;
  }
  if (/\b(how|help|what can you do)\b|எப்படி|உதவி/i.test(text)) {
    return say('Describe the issue and a nearby landmark. Review the draft, sign in and confirm to publish. You will receive a tracking ID.',
      'பிரச்சினையையும் அருகிலுள்ள அடையாளத்தையும் சொல்லுங்கள். வரைவைச் சரிபார்த்து, உள்நுழைந்து உறுதி செய்யுங்கள். கண்காணிப்பு எண் கிடைக்கும்.');
  }
  return null;
}

async function generateReply(messages, tamil, request, priority) {
  const options = {
    method: 'POST',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: [
        'You are GovChain, a civic help assistant. Reply in ' + (tamil ? 'natural Tamil script' : 'plain English') + '.',
        'Only the form assigns priority. Never independently rate urgency or promise a response time.',
        priority ? 'The current form priority is ' + priority + '. Keep your guidance consistent with that value.'
          : 'Do not speculate about priority. Refer to the draft for its current rating.',
        'Use the conversation to answer briefly. Ask one relevant follow-up when information is missing.',
        'Help with civic problems, drafting, attachments through the manual report form, or tracking with an ISS number.',
        'Keep chat replies separate from the draft. Suggest edits in chat and never claim to have edited the form.',
        'You cannot submit, verify, contact authorities or look up live status. Never claim to have acted.',
        'A citizen must review the separate draft, sign in and confirm publication. Avoid requesting personal information.',
        'Use plain text, no markup. For unrelated requests explain the civic scope.'
      ].join(' ') }] },
      contents: messages.map(message => ({
        role: message.role === 'assistant' ? 'model' : 'user', parts: [{ text: message.content }],
      })),
      generationConfig: { maxOutputTokens: 512, temperature: 0.35, thinkingConfig: { thinkingLevel: 'minimal' } },
    }),
  };
  // Only retry retired or missing models. Quota errors stay on the local path.
  const primary = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const endpoint = model => 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent';
  let response = await request(endpoint(primary), options);
  const successor = 'gemini-flash-lite-latest';
  if ([404, 410].includes(response.status) && primary !== successor) {
    response = await request(endpoint(successor), options);
  }
  if (!response.ok) {
    const error = (await response.json().catch(() => null))?.error;
    const reason = error?.details?.find(detail => detail['@type'] === 'type.googleapis.com/google.rpc.ErrorInfo')?.reason;
    const knownReasons = ['API_KEY_INVALID', 'API_KEY_SERVICE_BLOCKED', 'API_KEY_EXPIRED', 'SERVICE_DISABLED', 'BILLING_DISABLED'];
    console.warn('Gemini request failed', {
      status: response.status,
      reason: knownReasons.includes(reason) ? reason : undefined,
    });
    throw new Error('Model unavailable');
  }
  const parts = (await response.json()).candidates?.[0]?.content?.parts || [];
  const answer = parts.filter(part => !part.thought).map(part => part.text).join('').trim();
  if (!answer || (tamil && !/[\u0b80-\u0bff]/.test(answer))) {
    console.warn('Gemini returned no usable reply', { language: tamil ? 'ta' : 'en' });
    throw new Error('No usable reply');
  }
  return answer.slice(0, 2000);
}

async function converse({ messages, language, description, useModel }, request = fetch) {
  const text = messages.at(-1).content;
  const tamil = language === 'ta' || (language !== 'en' && /[\u0b80-\u0bff]/.test(text));
  if (/^(thank you|thanks|நன்றி)[!. ]*$/i.test(text)) {
    return { report: null, mode: 'local', reply: tamil ? 'மகிழ்ச்சி! வேறு ஏதேனும் உதவி வேண்டுமா?' : 'You’re welcome! What else can I help with?' };
  }
  const previous = description && /priority|why|ஏன்|முன்னுரிமை/i.test(text) ? await processIntakeConversation([{ role: 'user', content: description }], tamil) : null;
  const answer = localAnswer(text, tamil, previous?.draftReport);
  if (previous && /\bpriority\b|முன்னுரிமை/i.test(text)) {
    const { suggestedPriority, priorityExplanation } = previous.draftReport;
    const label = tamil
      ? { low: 'குறைவு', medium: 'நடுத்தரம்', high: 'அதிகம்', critical: 'அவசரம்' }[suggestedPriority]
      : suggestedPriority;
    return { report: null, reply: label + ' — ' + priorityExplanation, mode: 'local' };
  }
  const question = /[?？]/.test(text)
    || /^(what|which|when|where|can|could|would|will|did|do|does|is|are|why|tell me|who|please|translate|rewrite|summarize|explain|make it|draft a)\b/i.test(text)
    || /எத்தனை|என்ன சொன்னேன்|எப்போது|எங்கே|எந்த |மொழிபெயர்|சுருக்கி|விளக்கவும்|எழுதவும்/.test(text);
  const combined = [description, text].filter(Boolean).join(' ');
  let report = null;
  if (!answer && !question && combined.length <= 2000) {
    const result = await processIntakeConversation([{ role: 'user', content: combined }], tamil);
    if (description || !result.isAiFallback || result.draftReport.suggestedPriority === 'critical') report = result;
  }
  if (!answer && !question && combined.length > 2000) {
    return { report: null, mode: 'local', reply: tamil ? 'வரைவை 2000 எழுத்துகளுக்குள் சுருக்கவும்.' : 'Shorten the draft to 2,000 characters before adding more details.' };
  }
  const fallback = answer || report?.assistantReply || (tamil
    ? 'என்ன நடந்தது, எங்கு நடந்தது என்று கூறுங்கள். மற்ற பிரச்சினைகளுக்கு சாதாரண புகார் படிவத்தைப் பயன்படுத்தலாம்.'
    : 'What happened and where? If the category is unclear, use the manual report form.');
  if (report?.draftReport.suggestedPriority === 'critical') {
    return { report, reply: report.draftReport.priorityExplanation, mode: 'local' };
  }
  if (useModel && process.env.GEMINI_API_KEY) {
    try {
      return { report, reply: await generateReply(messages, tamil, request, report?.draftReport.suggestedPriority), mode: 'gemini' };
    } catch {
      // Keep draft creation available during quota limits and provider outages.
    }
  }
  return { report, reply: fallback, mode: useModel ? 'fallback' : 'local' };
}

module.exports = { converse };
