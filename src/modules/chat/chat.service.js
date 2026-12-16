const { prisma } = require('../../config/database');

const CATEGORY_EXAMPLES = {
  road_damage: ['pothole', 'road damage', 'broken road', 'deep pothole', 'potholes', 'சாலை', 'பள்ளம்', 'asphalt', 'crater', 'divider', 'footpath', 'traffic signal', 'sidewalk'],
  water_supply: ['water', 'குடிநீர்', 'தண்ணீர்', 'pipe', 'leak', 'drinking water', 'burst pipe', 'water leak', 'tap', 'pipeline', 'tanker', 'contamination', 'pressure'],
  drainage: ['drain', 'blocked drain', 'drainage', 'sewer', 'sewage overflow', 'கழிவுநீர்', 'sewage', 'clog', 'gutter', 'manhole', 'overflow', 'stagnant', 'rainwater'],
  waste_management: ['garbage collection', 'uncollected garbage', 'garbage', 'rubbish', 'குப்பை', 'trash', 'waste', 'dump', 'dustbin', 'litter', 'debris', 'dead animal'],
  street_lights: ['street lights', 'street light', 'light', 'lights', 'streetlight', 'streetlights', 'தெருவிளக்கு', 'lamp', 'dark', 'bulb', 'pole', 'blackout', 'illumination'],
  unsafe_construction: ['building', 'crack', 'collapse', 'scaffolding', 'cement', 'demolition', 'unauthorized', 'beam'],
  corruption: ['bribe', 'extortion', 'scam', 'fraud', 'illegal fee', 'commission'],
  noise: ['loudspeaker', 'noise', 'loud music', 'சத்தம்', 'decibel', 'honking', 'music', 'generator'],
  transport: ['bus', 'buses', 'bus service', 'metro', 'பேருந்து'],
  public_facilities: ['public toilet', 'playground', 'park', 'restroom', 'பூங்கா'],
  education: ['classroom', 'teacher', 'school building', 'பள்ளி'],
  healthcare: ['clinic', 'medicine', 'doctor', 'hospital staff', 'மருத்துவமனை'],
  environment: ['pollution', 'smog', 'tree cutting', 'toxic smoke', 'மாசு'],
  encroachment: ['encroach', 'pavement', 'illegal shop', 'blocking', 'vendor', 'land grab'],
};

// Nearest-neighbour text classifier. Fit inverse document frequencies once per process.
function terms(text) {
  return new Set(text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) || []);
}

const examples = Object.entries(CATEGORY_EXAMPLES).flatMap(([category, phrases]) =>
  phrases.map(phrase => ({ category, words: terms(phrase) }))
);
const frequency = new Map();
for (const { words } of examples) {
  for (const word of words) frequency.set(word, (frequency.get(word) || 0) + 1);
}
const weights = new Map([...frequency].map(([word, count]) =>
  [word, Math.log(1 + examples.length / count) ** 2]
));

function predictCategory(text) {
  // Prefer the reported problem over landmarks such as a bus stop or hospital.
  const [problem] = text.split(/\b(?:near|opposite|beside|outside|next to)\b/i);
  const primary = matchExamples(terms(problem));
  return primary === 'other' ? matchExamples(terms(text)) : primary;
}

function matchExamples(input) {
  let best = 0;
  let category = 'other';
  // Cosine similarity with binary term frequencies. Input norm is constant for all examples.
  for (const example of examples) {
    let dot = 0;
    let normSquared = 0;
    for (const word of example.words) {
      const weight = weights.get(word);
      normSquared += weight;
      if (input.has(word)) dot += weight;
    }
    const score = dot / Math.sqrt(normSquared);
    if (score > best && (dot === normSquared || dot / normSquared > 0.6)) {
      best = score;
      category = example.category;
    }
  }
  return category;
}

function classifyText(text) {
  const lower = text.toLowerCase();
  const matchedCategory = predictCategory(text);

  // Assess priority
  let priority = 'medium';
  let explanation = 'Standard local public service request requiring departmental review.';

  if (
    /\b(exposed|live|fallen) (electric(al)? )?(wire|cable)s?\b/.test(lower) ||
    lower.includes('live wire') ||
    lower.includes('collapse') || lower.includes('மின்கம்பி') ||
    lower.includes('gas leak') ||
    lower.includes('sparking') ||
    lower.includes('fire hazard')
  ) {
    priority = 'critical';
    explanation = 'Urgent public safety hazard detected — contact local emergency services if anyone is in danger. This form does not dispatch assistance.';
  } else if (
    lower.includes('overflow') ||
    lower.includes('flooding') ||
    lower.includes('hospital') ||
    lower.includes('school zone') ||
    lower.includes('deep crater')
  ) {
    priority = 'high';
    explanation = 'High-impact civic issue affecting public health, transit, or community safety.';
  } else if (lower.includes('minor') || lower.includes('cosmetic') || lower.includes('paint')) {
    priority = 'low';
    explanation = 'Non-critical maintenance request.';
  }

  return { category: matchedCategory, priority, explanation };
}

async function findPotentialDuplicates(category, text) {
  try {
    const words = text
      .split(/\s+/)
      .filter((w) => w.length > 4)
      .slice(0, 5);

    if (words.length === 0) return [];

    const existingIssues = await prisma.issue.findMany({
      where: {
        isPublic: true,
        category,
        status: { notIn: ['resolved', 'closed', 'rejected'] },
        OR: words.map((word) => ({
          title: { contains: word, mode: 'insensitive' },
        })),
      },
      take: 3,
      select: {
        id: true,
        trackingId: true,
        title: true,
        status: true,
        locationText: true,
        createdAt: true,
      },
    });

    return existingIssues;
  } catch (_err) {
    return [];
  }
}

async function processIntakeConversation(messages) {
  const userMessages = messages.filter((m) => m.role === 'user').map((m) => m.content);
  const fullUserText = userMessages.join(' ');

  const { category, priority, explanation } = classifyText(fullUserText);

  // Derive title from the first sentence or first 10 words
  const firstSentence = userMessages[0] ? userMessages[0].split(/[.!?]/)[0].trim() : 'Civic Issue Report';
  const suggestedTitle =
    firstSentence.length > 5 && firstSentence.length <= 100
      ? firstSentence
      : fullUserText.slice(0, 100).trim();

  // Check potential duplicates
  const duplicates = await findPotentialDuplicates(category, fullUserText);

  return {
    isAiFallback: category === 'other',
    draftReport: {
      title: suggestedTitle,
      description: fullUserText,
      suggestedCategory: category,
      suggestedPriority: priority,
      priorityExplanation: explanation,
      evidenceChecklist: [
        'Clear photograph showing the physical issue',
        'Surrounding landmark or road sign photo',
        'Accurate map coordinate or street name',
      ],
      disclaimer:
        'AI-assisted category suggestion with rule-based priority. You must review, edit, and confirm all fields before official submission.',
    },
    potentialDuplicates: duplicates,
    assistantReply: category === 'other'
      ? 'Please select a category below and add what happened and where. Review the priority before submitting.'
      : `Suggested category: ${category.replace(/_/g, ' ')}. Priority: ${priority}. Check the draft below and add a landmark.`,
  };
}

module.exports = { processIntakeConversation };
