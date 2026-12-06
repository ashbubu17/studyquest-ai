// Mini-game catalogue. Every game is tied to a real chapter and uses either generated items with computed answers
// (maths, scale) or reviewed content from the curriculum (BM idioms, published practice questions).
import type { CharacterId } from '@/lib/types';

export interface GameInfo { id: string; name: string; subject_id: string; chapter: string; icon: string; host: CharacterId; desc: string; how: string }

export const GAMES: GameInfo[] = [
  { id: 'number-race', name: 'Number Race', subject_id: 'f2-mt', chapter: 'Bab 1 Pola dan Jujukan', icon: '🏎️', host: 'tralalero',
    desc: 'Find the next term of each sequence before the clock runs out.', how: 'Each correct answer moves your car forward and adds time. Wrong answers cost 3 seconds.' },
  { id: 'factor-match', name: 'Factor Match', subject_id: 'f2-mt', chapter: 'Bab 2 Pemfaktoran dan Pecahan Algebra', icon: '🧩', host: 'chimpanzini',
    desc: 'Match each expression with its factorised form.', how: 'Tap an expression, then tap its factors. Clear the board with as few mistakes as possible.' },
  { id: 'scale-quest', name: 'Scale Quest', subject_id: 'f2-gg', chapter: 'Bab 1 Skala dan Jarak', icon: '🗺️', host: 'bombardiro',
    desc: 'Convert map distances to real distances using the scale.', how: 'Read the scale, work out the real distance in km, and choose the right answer.' },
  { id: 'peribahasa-pairs', name: 'Peribahasa Pairs', subject_id: 'f2-bm', chapter: 'Simpulan Bahasa & Peribahasa', icon: '🃏', host: 'cappuccina',
    desc: 'A memory game: pair each simpulan bahasa or peribahasa with its meaning.', how: 'Flip two cards. If the phrase matches the meaning, they stay open.' },
  { id: 'order-it', name: 'Order It!', subject_id: 'f2-sj', chapter: 'Sejarah & Sains sequences', icon: '📜', host: 'patapim',
    desc: 'Put steps and events in the right order — uses reviewed "order" questions from your lessons.', how: 'Tap items in order. Finish all rounds for a bonus.' },
  { id: 'tense-detective', name: 'Tense Detective', subject_id: 'f2-en', chapter: 'Module 1 Tenses', icon: '🕵️', host: 'tungtung',
    desc: 'Rapid-fire grammar: spot the correct tense in each sentence.', how: '60 seconds. Build a streak for bonus points.' },
  { id: 'bio-sort', name: 'Bio Sort', subject_id: 'f2-sc', chapter: 'Bab 1 Biodiversiti', icon: '🦋', host: 'patapim',
    desc: 'Sort animals into vertebrates and invertebrates.', how: 'Swipe or tap the correct bin for each animal before it reaches the bottom.' },
];

/** Small seeded PRNG so a round can be replayed for checking. */
export function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1_000_000) / 1_000_000; }; }
export const pick = <T,>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length)];
export function shuffle<T>(r: () => number, xs: T[]) { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export interface SeqItem { terms: number[]; answer: number; rule: string }
export function makeSequence(r: () => number, level: number): SeqItem {
  const kind = level < 3 ? pick(r, ['add', 'sub']) : pick(r, ['add', 'sub', 'mul', 'square', 'fib']);
  const a = 1 + Math.floor(r() * 9);
  const d = 2 + Math.floor(r() * (3 + level));
  let terms: number[] = []; let rule = '';
  if (kind === 'add') { terms = [0, 1, 2, 3].map((i) => a + i * d); rule = `add ${d}`; }
  if (kind === 'sub') { const s = a + 4 * d + 10; terms = [0, 1, 2, 3].map((i) => s - i * d); rule = `subtract ${d}`; }
  if (kind === 'mul') { const m = 2 + Math.floor(r() * 2); terms = [0, 1, 2, 3].map((i) => a * m ** i); rule = `multiply by ${m}`; }
  if (kind === 'square') { const o = Math.floor(r() * 4); terms = [1, 2, 3, 4].map((i) => (i + o) ** 2); rule = 'square numbers'; }
  if (kind === 'fib') { const t = [a, a + 1]; while (t.length < 5) t.push(t[t.length - 1] + t[t.length - 2]); terms = t.slice(0, 4); rule = 'add the two previous terms'; }
  const next = kind === 'add' ? terms[3] + d : kind === 'sub' ? terms[3] - d : kind === 'mul' ? terms[3] * (terms[1] / terms[0]) : kind === 'square' ? (Math.sqrt(terms[3]) + 1) ** 2 : terms[3] + terms[2];
  return { terms, answer: next, rule };
}

export interface FactorPair { expr: string; factored: string }
export function makeFactorPairs(r: () => number, n: number): FactorPair[] {
  const out: FactorPair[] = []; const seen = new Set<string>();
  const sign = (k: number) => (k < 0 ? `− ${-k}` : `+ ${k}`);
  while (out.length < n) {
    const kind = pick(r, ['common', 'diff2', 'trinomial']);
    let p: FactorPair;
    if (kind === 'common') { const k = 2 + Math.floor(r() * 7); const b = 1 + Math.floor(r() * 9); p = { expr: `${k}x ${sign(k * b)}`, factored: `${k}(x ${sign(b)})` }; }
    else if (kind === 'diff2') { const a = 1 + Math.floor(r() * 9); p = { expr: `x² − ${a * a}`, factored: `(x + ${a})(x − ${a})` }; }
    else { const a = 1 + Math.floor(r() * 6); const b = 1 + Math.floor(r() * 6); p = { expr: `x² ${sign(a + b)}x ${sign(a * b)}`, factored: `(x + ${Math.min(a, b)})(x + ${Math.max(a, b)})` }; }
    if (!seen.has(p.expr)) { seen.add(p.expr); out.push(p); }
  }
  return out;
}

export interface ScaleItem { ratio: number; mapCm: number; km: number; options: number[] }
export function makeScale(r: () => number): ScaleItem {
  const ratio = pick(r, [25_000, 50_000, 63_360, 100_000, 200_000, 250_000, 500_000]);
  const mapCm = pick(r, [1.5, 2, 2.5, 3, 4, 4.5, 5, 6, 7.5, 8]);
  const km = Math.round(((mapCm * ratio) / 100_000) * 1000) / 1000;
  const opts = new Set([km, km * 10, km / 10, Math.round(km * 1.5 * 1000) / 1000]);
  return { ratio, mapCm, km, options: shuffle(r, [...opts]) };
}

// Animal classification facts (vertebrate = has a backbone). Standard, uncontroversial examples.
export const ANIMALS: { name: string; emoji: string; vertebrate: boolean }[] = [
  { name: 'Ikan / Fish', emoji: '🐟', vertebrate: true }, { name: 'Katak / Frog', emoji: '🐸', vertebrate: true }, { name: 'Ular / Snake', emoji: '🐍', vertebrate: true },
  { name: 'Burung / Bird', emoji: '🐦', vertebrate: true }, { name: 'Kucing / Cat', emoji: '🐱', vertebrate: true }, { name: 'Penyu / Turtle', emoji: '🐢', vertebrate: true },
  { name: 'Ikan paus / Whale', emoji: '🐋', vertebrate: true }, { name: 'Kelawar / Bat', emoji: '🦇', vertebrate: true }, { name: 'Buaya / Crocodile', emoji: '🐊', vertebrate: true },
  { name: 'Rama-rama / Butterfly', emoji: '🦋', vertebrate: false }, { name: 'Lipas / Cockroach', emoji: '🪳', vertebrate: false }, { name: 'Siput / Snail', emoji: '🐌', vertebrate: false },
  { name: 'Labah-labah / Spider', emoji: '🕷️', vertebrate: false }, { name: 'Sotong / Squid', emoji: '🦑', vertebrate: false }, { name: 'Cacing / Worm', emoji: '🪱', vertebrate: false },
  { name: 'Ketam / Crab', emoji: '🦀', vertebrate: false }, { name: 'Lebah / Bee', emoji: '🐝', vertebrate: false }, { name: 'Obor-obor / Jellyfish', emoji: '🪼', vertebrate: false },
];
