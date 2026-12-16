const { describe, it } = require('node:test');
const assert = require('node:assert');
const { processIntakeConversation } = require('../src/modules/chat/chat.service');

describe('AI Civic Chat Intake & Triage Engine', () => {
  it('should categorize road crater report and assign proper priority', async () => {
    const messages = [
      {
        role: 'user',
        content: 'There is a huge pothole cluster on the main road that is dangerous for motorcycles.',
      },
    ];

    const result = await processIntakeConversation(messages);
    assert.strictEqual(result.draftReport.suggestedCategory, 'road_damage');
    assert.strictEqual(result.isAiFallback, false);
    assert.ok(result.draftReport.title.length > 0);
    assert.ok(result.draftReport.evidenceChecklist.length > 0);
  });

  it('should classify live electric wire hazard as critical priority', async () => {
    const messages = [
      {
        role: 'user',
        content: 'A live wire is sparking and fell on the street after the storm, severe electric hazard!',
      },
    ];

    const result = await processIntakeConversation(messages);
    assert.strictEqual(result.draftReport.suggestedPriority, 'critical');
    assert.ok(result.draftReport.priorityExplanation.includes('Urgent public safety hazard'));
  });

  it('should classify water pipe bursts correctly', async () => {
    const messages = [
      {
        role: 'user',
        content: 'Drinking water pipeline ruptured and water is flooding the street.',
      },
    ];

    const result = await processIntakeConversation(messages);
    assert.strictEqual(result.draftReport.suggestedCategory, 'water_supply');
  });
});

for (const [text, category] of [
  ['Starting a complaint about loud music on the road', 'noise'],
  ['Garbage piling up near the bus stop', 'waste_management'],
  ['குப்பை அகற்றப்படவில்லை', 'waste_management'],
  ['I want to start a request', 'other'],
  ['Streetlights broken since Monday', 'street_lights'],
]) {
  it('routes ' + text, async () => {
    const result = await processIntakeConversation([{ role: 'user', content: text }]);
    assert.strictEqual(result.draftReport.suggestedCategory, category);
  });
}

const { converse } = require('../src/modules/chat/conversation');
const turn = content => ({ role: 'user', content });

it('keeps chat questions out of the report and explains priority in Tamil', async () => {
  const greeting = await converse({ messages: [turn('வணக்கம்')] });
  assert.equal(greeting.report, null);
  assert.match(greeting.reply, /வணக்கம்/);
  const draft = await converse({ messages: [turn('எங்கள் தெருவில் குப்பை அகற்றப்படவில்லை')] });
  assert.equal(draft.report.draftReport.suggestedCategory, 'waste_management');
  const followUp = await converse({ messages: [turn('ஏன் இந்த முன்னுரிமை?')], description: draft.report.draftReport.description });
  assert.equal(followUp.report, null);
  assert.match(followUp.reply, /துறை/);
});

it('uses prior turns with consent and keeps local drafts when the model fails', async t => {
  const previous = process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  });
  process.env.GEMINI_API_KEY = 'mock';
  const messages = [turn('Broken water pipe'), { role: 'assistant', content: 'Where?' }, turn('Near the school')];
  const options = { messages, description: 'Broken water pipe', useModel: true };
  const result = await converse(options, async (url, init) => {
    const { contents: history, systemInstruction } = JSON.parse(init.body);
    assert.ok(systemInstruction.parts[0].text.includes('current form priority is medium'));
    assert.deepEqual(history.map(entry => entry.role), ['user', 'model', 'user']);
    return Response.json({ candidates: [{ content: { parts: [{ text: 'I added the school.' }] } }] });
  });
  assert.equal(result.mode, 'gemini');
  const offline = await converse(options, async () => new Response(null, { status: 429 }));
  assert.equal(offline.mode, 'fallback');
  assert.equal(offline.report.draftReport.description, 'Broken water pipe Near the school');
  const local = await converse({ ...options, useModel: false }, () => assert.fail('Unexpected provider call'));
  assert.equal(local.mode, 'local');
});

it('keeps follow-up questions and rewriting requests out of the published description', async () => {
  for (const question of ['Which gate did I mention? Answer with the gate number.', 'Rewrite that in Tamil', 'எத்தனை நாட்கள் என்று சொன்னேன்']) {
    const result = await converse({ messages: [turn(question)], description: 'A pipe burst near gate 7.' });
    assert.equal(result.report, null);
  }
});

it('uses the rolling Flash-Lite alias for retired models only', async t => {
  const previous = process.env.GEMINI_API_KEY;
  t.after(() => {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  });
  process.env.GEMINI_API_KEY = 'mock';
  const calls = [];
  const options = { messages: [turn('How can I track a report?')], useModel: true };
  const result = await converse(options, async url => {
    calls.push(url);
    if (calls.length === 1) return new Response(null, { status: 404 });
    return Response.json({ candidates: [{ content: { parts: [{ text: 'Use your tracking ID.' }] } }] });
  });
  assert.equal(result.mode, 'gemini');
  assert.equal(calls.length, 2);
  assert.match(calls[1], /gemini-flash-lite-latest:generateContent$/);
  let attempts = 0;
  await converse(options, async () => {
    attempts++;
    return new Response(null, { status: 429 });
  });
  assert.equal(attempts, 1);
});

it('reads the form priority in both languages without asking the model to reclassify', async () => {
  for (const [question, label] of [['What is the priority?', 'medium'], ['என்ன முன்னுரிமை?', 'நடுத்தரம்']]) {
    const result = await converse({ messages: [turn(question)], description: 'Broken water pipe near gate 7', useModel: true });
    assert.ok(result.reply.startsWith(label));
    assert.equal(result.report, null);
  }
});
