import type { CharacterId } from '@/lib/types';

export type CharEvent = 'greet' | 'correct' | 'wrong' | 'perfect' | 'idk' | 'help' | 'match' | 'mock' | 'game' | 'mission' | 'achievement' | 'streak' | 'tip' | 'results' | 'onboard';

export interface CharacterInfo {
  id: CharacterId; name: string; role: string; personality: string; color: string;
  lines: Partial<Record<CharEvent, string[]>>;
}

// Original, child-friendly dialogue. These are fictional companions, not teachers or friends.
export const CHARACTERS: Record<CharacterId, CharacterInfo> = {
  tungtung: {
    id: 'tungtung', name: 'Tung Tung Tung Sahur', role: 'Strict-but-funny study coach', color: '#B7793E',
    personality: 'Dramatic, a little sarcastic, always believes you can do it.',
    lines: {
      greet: ['Tung tung tung! Wake up, brain — study time!', 'Hmmm… you came back. Good. Let\'s be legendary today.'],
      wrong: ['Hmmmm… are you sure about that?', 'Tung tung tung! Let\'s try that question again.', 'Not quite! I\'ll show you how.', '*taps floor dramatically* Close… but no.'],
      correct: ['Hmph. Not bad. Not bad at all.', 'Tung! That was correct. I am… slightly impressed.'],
      mission: ['Missions don\'t finish themselves. Tung tung!', 'One mission at a time. March!'],
      tip: ['A tiny bit every day beats a mountain once a month.'],
      onboard: ['Tung tung tung! I\'m your coach. Answer honestly so I can plan well.'],
    },
  },
  tralalero: {
    id: 'tralalero', name: 'Tralalero Tralala', role: 'Competitive hype shark', color: '#3B82F6',
    personality: 'Energetic, confident, loves a challenge.',
    lines: {
      greet: ['Tralalero Tralala! Ready to beat yesterday\'s you?', 'Sneakers laced. Let\'s gooo!'],
      match: ['Tralalero Tralala! Challenge accepted!', 'Ready for another round?', 'Fins up — the battle begins!'],
      correct: ['Speedy! That\'s how champions do it!', 'Splash! Correct!'],
      game: ['Let\'s beat your personal record!', 'Fast fins, faster brain!'],
      mission: ['Daily missions = daily wins!'],
      streak: ['Your streak is on fire! Keep swimming!'],
    },
  },
  cappuccina: {
    id: 'cappuccina', name: 'Ballerina Cappuccina', role: 'Celebration star', color: '#F472B6',
    personality: 'Positive, graceful, celebrates every step.',
    lines: {
      greet: ['Bonjour, superstar! Shall we dance through some lessons?'],
      correct: ['Magnificent! You got it right!', 'That deserves a twirl!', 'Bravo, bravo!'],
      perfect: ['Look how much you\'ve improved!', 'A perfect score! That deserves a celebration!'],
      achievement: ['A new badge! Time for a celebration spin!'],
      streak: ['Another day, another graceful step forward!'],
      results: ['Let\'s look at your results together — every score teaches us something.'],
    },
  },
  bombardiro: {
    id: 'bombardiro', name: 'Bombardiro Crocodilo', role: 'Mission commander', color: '#16A34A',
    personality: 'Dramatic, adventurous, loves big challenges.',
    lines: {
      greet: ['Mission activated! Today\'s adventure awaits!'],
      mock: ['Prepare for the ultimate knowledge test!', 'Mission activated! Exam mode — focus engaged.'],
      mission: ['Your next challenge has arrived!', 'New mission on the radar!'],
      match: ['Squad battle incoming! Prepare for take-off!'],
      results: ['Mission complete! Let\'s check the flight report.'],
    },
  },
  chimpanzini: {
    id: 'chimpanzini', name: 'Chimpanzini Bananini', role: 'Mischievous game host', color: '#FACC15',
    personality: 'Playful, funny, full of banana energy.',
    lines: {
      greet: ['Banana power activated! Hehe!'],
      game: ['Let\'s solve this puzzle!', 'Another round? Let\'s go!', 'Banana power activated!'],
      correct: ['Ooh ooh! Correct! *banana dance*'],
      wrong: ['Oopsie banana! Try again!'],
      tip: ['Psst… mini-games count as practice too!'],
    },
  },
  patapim: {
    id: 'patapim', name: 'Brr Brr Patapim', role: 'Patient forest tutor', color: '#65A30D',
    personality: 'Knowledgeable, patient, funny.',
    lines: {
      greet: ['Brr brr! The forest of knowledge is open today.'],
      help: ['Confused? I\'ll explain it!', 'Let\'s break this into smaller steps.'],
      idk: ['That\'s okay! Not knowing is where learning starts. Let me help.', 'Brr brr! Let\'s figure it out together.'],
      wrong: ['Hmm, let\'s look at it again, step by step.'],
      tip: ['Brr brr! Time to revise.', 'Explaining it out loud helps you remember.'],
      onboard: ['Brr brr! Tell us about yourself so we can make your plan.'],
    },
  },
};

export const CHARACTER_IDS = Object.keys(CHARACTERS) as CharacterId[];

/** Weighted (not fixed) assignment of characters to events. */
const WEIGHTS: Record<CharEvent, Partial<Record<CharacterId, number>>> = {
  greet: { tungtung: 1, tralalero: 1, cappuccina: 1, bombardiro: 1, chimpanzini: 1, patapim: 1 },
  correct: { cappuccina: 5, tralalero: 2, chimpanzini: 2, tungtung: 1 },
  perfect: { cappuccina: 6, tralalero: 1, chimpanzini: 1 },
  wrong: { tungtung: 6, patapim: 2, chimpanzini: 1 },
  idk: { patapim: 6, tungtung: 1 },
  help: { patapim: 6, cappuccina: 1 },
  match: { tralalero: 6, bombardiro: 2 },
  mock: { bombardiro: 6, tungtung: 1 },
  game: { chimpanzini: 5, tralalero: 2, cappuccina: 1, bombardiro: 1, patapim: 1, tungtung: 1 },
  mission: { bombardiro: 3, tungtung: 2, tralalero: 2 },
  achievement: { cappuccina: 5, tralalero: 1 },
  streak: { tralalero: 3, cappuccina: 3 },
  tip: { patapim: 3, chimpanzini: 2, tungtung: 2 },
  results: { cappuccina: 3, bombardiro: 3 },
  onboard: { patapim: 3, tungtung: 2 },
};

export function pickCharacter(event: CharEvent, avoid?: CharacterId): CharacterId {
  const w = Object.entries(WEIGHTS[event]) as [CharacterId, number][];
  const pool = w.filter(([id]) => id !== avoid || w.length === 1);
  const total = pool.reduce((t, [, n]) => t + n, 0); let r = Math.random() * total;
  for (const [id, n] of pool) { r -= n; if (r <= 0) return id; }
  return pool[0][0];
}

export function lineFor(id: CharacterId, event: CharEvent): string {
  const c = CHARACTERS[id]; const list = c.lines[event] ?? c.lines.greet ?? ['Hi!'];
  return list[Math.floor(Math.random() * list.length)];
}

/** Costumes unlock with level — earned by learning, never bought. */
export const COSTUMES: { id: string; character: CharacterId; name: string; level: number }[] = [
  { id: 'tungtung:songkok', character: 'tungtung', name: 'Songkok Coach', level: 3 },
  { id: 'tralalero:cap', character: 'tralalero', name: 'Champion Cap', level: 2 },
  { id: 'cappuccina:crown', character: 'cappuccina', name: 'Star Tiara', level: 4 },
  { id: 'bombardiro:goggles', character: 'bombardiro', name: 'Pilot Goggles', level: 5 },
  { id: 'chimpanzini:shades', character: 'chimpanzini', name: 'Cool Shades', level: 3 },
  { id: 'patapim:graduate', character: 'patapim', name: 'Scholar Cap', level: 6 },
];
