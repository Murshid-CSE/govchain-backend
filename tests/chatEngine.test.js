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
