/** Roommate matching: a short lifestyle questionnaire and the compatibility score between two students. */

export const LIFESTYLE_QUESTIONS = [
  {
    id: 'sleep',
    label: 'When do you usually sleep?',
    topic: 'bedtime',
    weight: 3,
    options: [
      { id: 'before_10', label: 'Before 10 pm' },
      { id: '10_12', label: '10 pm – midnight' },
      { id: 'after_12', label: 'After midnight' },
    ],
  },
  {
    id: 'wake',
    label: 'When do you usually wake up?',
    topic: 'wake-up time',
    weight: 2,
    options: [
      { id: 'before_6', label: 'Before 6 am' },
      { id: '6_8', label: '6 – 8 am' },
      { id: 'after_8', label: 'After 8 am' },
    ],
  },
  {
    id: 'lights',
    label: 'Lights while you sleep?',
    topic: 'lights at night',
    weight: 3,
    options: [
      { id: 'dark', label: 'Completely dark' },
      { id: 'dim', label: 'A dim light is fine' },
      { id: 'any', label: "Doesn't matter", any: true },
    ],
  },
  {
    id: 'noise',
    label: 'Noise in the room?',
    topic: 'noise level',
    weight: 3,
    options: [
      { id: 'quiet', label: 'I need silence' },
      { id: 'some', label: 'A little is fine' },
      { id: 'loud', label: 'Music and calls are fine' },
    ],
  },
  {
    id: 'study',
    label: 'When do you study?',
    topic: 'study time',
    weight: 1,
    options: [
      { id: 'morning', label: 'Mornings' },
      { id: 'night', label: 'Late at night' },
      { id: 'any', label: 'Whenever', any: true },
    ],
  },
  {
    id: 'tidy',
    label: 'How tidy are you?',
    topic: 'tidiness',
    weight: 2,
    options: [
      { id: 'very', label: 'Very tidy' },
      { id: 'normal', label: 'Normal' },
      { id: 'relaxed', label: 'Relaxed' },
    ],
  },
  {
    id: 'guests',
    label: 'Friends over in the room?',
    topic: 'guests',
    weight: 2,
    options: [
      { id: 'rarely', label: 'Rarely or never' },
      { id: 'sometimes', label: 'Sometimes' },
      { id: 'often', label: 'Often' },
    ],
  },
  {
    id: 'temperature',
    label: 'AC / fan?',
    topic: 'room temperature',
    weight: 1,
    options: [
      { id: 'cool', label: 'Cool' },
      { id: 'normal', label: 'Normal' },
      { id: 'warm', label: 'Warm' },
    ],
  },
  {
    id: 'food',
    label: 'Eating in the room?',
    topic: 'food in the room',
    weight: 1,
    options: [
      { id: 'yes', label: 'Fine with it' },
      { id: 'no', label: 'Prefer not' },
    ],
  },
  {
    id: 'social',
    label: 'Chatty or quiet?',
    topic: 'chattiness',
    weight: 1,
    options: [
      { id: 'quiet', label: 'Keep to myself' },
      { id: 'chatty', label: 'Love to chat' },
    ],
  },
] as const;

export type LifestyleQuestionId = (typeof LIFESTYLE_QUESTIONS)[number]['id'];
export type LifestyleAnswers = Partial<Record<LifestyleQuestionId, string>>;

export const LANGUAGES = Object.freeze(['Hindi', 'English', 'Punjabi', 'Haryanvi', 'Bengali', 'Marathi', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Odia', 'Urdu', 'Other'] as const);
export const MAX_DEALBREAKERS = 2;

/** A student's own answers (only ever shown to that student). */
export interface LifestyleProfileView {
  answers: LifestyleAnswers;
  /** Questions where a different answer rules a roommate out. */
  dealbreakers: LifestyleQuestionId[];
  languages: string[];
  /** Appear in other students' "Find a roommate" suggestions. */
  discoverable: boolean;
  updatedAt: string;
}

export type LifestyleInput = Pick<LifestyleProfileView, 'answers' | 'dealbreakers' | 'languages'>;

export interface Compatibility {
  /** 0–100, or null when there is nothing to compare. */
  score: number | null;
  /** A must-have answer differs. */
  notAMatch: boolean;
  /** Plain-English reasons, best first (never the other person's raw answers). */
  reasons: string[];
}

const byId = new Map(LIFESTYLE_QUESTIONS.map((q) => [q.id, q]));

/** 1 = same (or one side doesn't mind), 0 = opposite ends of the scale. Null if either didn't answer. */
function similarity(id: LifestyleQuestionId, x?: string, y?: string): number | null {
  const q = byId.get(id)!;
  const options = q.options as readonly { id: string; any?: boolean }[];
  const ox = options.find((o) => o.id === x);
  const oy = options.find((o) => o.id === y);
  if (!ox || !oy) return null;
  if (ox.any || oy.any) return 1;
  const scale = options.filter((o) => !o.any);
  const d = Math.abs(scale.indexOf(ox) - scale.indexOf(oy));
  return 1 - d / Math.max(1, scale.length - 1);
}

/** How well two students would share a room. Symmetric. */
export function compatibility(a: LifestyleInput, b: LifestyleInput): Compatibility {
  let total = 0;
  let weights = 0;
  const same: { topic: string; weight: number }[] = [];
  const differ: { topic: string; weight: number; sim: number }[] = [];
  let broken: string | null = null;

  for (const q of LIFESTYLE_QUESTIONS) {
    const sim = similarity(q.id, a.answers[q.id], b.answers[q.id]);
    if (sim === null) continue;
    total += sim * q.weight;
    weights += q.weight;
    if (sim === 1) same.push({ topic: q.topic, weight: q.weight });
    else differ.push({ topic: q.topic, weight: q.weight, sim });
    const mustHave = a.dealbreakers.includes(q.id) || b.dealbreakers.includes(q.id);
    if (mustHave && sim < 1 && !broken) broken = q.topic;
  }

  const sharedLanguage = a.languages.some((l) => b.languages.includes(l));
  if (broken) return { score: 0, notAMatch: true, reasons: [`Different ${broken}, a must-have for one of you`] };
  if (!weights) return { score: null, notAMatch: false, reasons: [] };

  const score = Math.min(100, Math.round((100 * total) / weights) + (sharedLanguage ? 5 : 0));
  const reasons = same
    .sort((x, y) => y.weight - x.weight)
    .slice(0, 2)
    .map((s) => `Same ${s.topic}`);
  const worst = differ.sort((x, y) => x.sim - y.sim || y.weight - x.weight)[0];
  if (worst && worst.sim <= 0.5) reasons.push(`Different ${worst.topic}`);
  if (sharedLanguage) reasons.push('A language in common');
  return { score, notAMatch: false, reasons };
}

/**
 * Fit with everyone already in a room: the average score, and not a match if any one of them
 * is ruled out. Null score when nobody there has filled in their preferences.
 */
export function roomCompatibility(student: LifestyleInput, occupants: LifestyleInput[]): Compatibility {
  const pairs = occupants.map((o) => compatibility(student, o)).filter((c) => c.score !== null);
  if (!pairs.length) return { score: null, notAMatch: false, reasons: [] };
  const ruledOut = pairs.find((c) => c.notAMatch);
  if (ruledOut) return ruledOut;
  const score = Math.round(pairs.reduce((s, c) => s + c.score!, 0) / pairs.length);
  const reasons = [...new Set(pairs.flatMap((c) => c.reasons))].slice(0, 3);
  return { score, notAMatch: false, reasons };
}

/** Rooms and suggestions use these bands. */
export const matchBand = (score: number | null, notAMatch: boolean): 'great' | 'good' | 'fair' | 'poor' | 'none' =>
  notAMatch ? 'poor' : score === null ? 'none' : score >= 80 ? 'great' : score >= 65 ? 'good' : score >= 50 ? 'fair' : 'poor';

/** Match with the people already in a room (room map, part B). */
export interface RoomMatchView extends Compatibility {
  roomId: string;
  occupants: number;
  /** Occupants who filled in their preferences (only they count towards the score). */
  profiled: number;
}

export interface HostelMatches {
  hasProfile: boolean;
  rooms: RoomMatchView[];
}

/** Someone shown in "Find a roommate" or in a request (never their raw answers). */
export interface RoommatePerson extends Compatibility {
  userId: string;
  name: string;
  year: number | null;
  stream: string | null;
}

export interface RoommateRequestView {
  id: string;
  direction: 'incoming' | 'outgoing';
  person: RoommatePerson;
  createdAt: string;
}

export interface RoommateSuggestion extends RoommatePerson {
  /** A pending request between us, if any. */
  requestId: string | null;
  requestDirection: 'incoming' | 'outgoing' | null;
  /** People already in their roommate group (they'd join with them). */
  groupSize: number;
}

export interface RoommatesOverview {
  hasProfile: boolean;
  hasRoom: boolean;
  /** Members other than me, with my match to each. */
  group: { id: string; members: RoommatePerson[] } | null;
  incoming: RoommateRequestView[];
  outgoing: RoommateRequestView[];
}

export const MAX_GROUP_SIZE = 3;

/** "How is living with your roommates?" — asked once per room after a few weeks together. */
export interface RoommateFeedbackStatus {
  /** True when the student should be asked now. */
  due: boolean;
  given: { rating: number; comment: string | null } | null;
}
