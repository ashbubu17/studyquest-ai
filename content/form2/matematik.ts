import type { SubjectDef, QuestionDef, ChapterDef } from '../types.ts';

// Deterministic PRNG so generated question banks are stable between seed builds.
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = <T,>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length)];
const int = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
function shuffleWithAnswer(r: () => number, correct: string, wrong: string[]) {
  const opts = [correct, ...Array.from(new Set(wrong.filter((w) => w !== correct))).slice(0, 3)];
  for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return { options: opts, correct: opts.indexOf(correct) };
}
const sgn = (n: number) => (n < 0 ? `− ${-n}` : `+ ${n}`);
const term = (c: number, v: string) => (c === 1 ? v : c === -1 ? `−${v}` : `${c}${v}`);

// ------------------------------------------------------------ Chapter 1 generators
function genSequenceQuestions(): QuestionDef[] {
  const r = rng(101); const out: QuestionDef[] = [];
  // Next term of arithmetic sequences
  for (let i = 0; i < 14; i++) {
    const a = int(r, -10, 30); const d = pick(r, [-7, -5, -4, -3, 2, 3, 4, 5, 6, 8, 9, 11]);
    const seq = [0, 1, 2, 3].map((k) => a + k * d);
    out.push({ id: `seq-next-${i}`, sub: '1.2', concept: 'mt.f2.1.arith_next', type: 'numeric',
      difficulty: i < 5 ? 1 : 2, pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `What is the next number in the sequence?\n${seq.join(', ')}, …` },
      answer: { value: a + 4 * d },
      hint: 'Find the difference between two neighbouring numbers. Is it the same each time?',
      explanation: `Each term ${d > 0 ? 'increases' : 'decreases'} by ${Math.abs(d)}. So the next term is ${seq[3]} ${d > 0 ? '+' : '−'} ${Math.abs(d)} = ${a + 4 * d}.` });
  }
  // Geometric sequences
  for (let i = 0; i < 8; i++) {
    const a = pick(r, [1, 2, 3, 5, 64, 81, 128]); const big = a >= 64;
    const ratio = big ? pick(r, [0.5]) : pick(r, [2, 3]);
    const fix = (x: number) => (Number.isInteger(x) ? x : Number(x.toFixed(2)));
    const seq = [0, 1, 2, 3].map((k) => fix(a * ratio ** k));
    out.push({ id: `seq-geo-${i}`, sub: '1.2', concept: 'mt.f2.1.geo_next', type: 'numeric', difficulty: 3,
      pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `Find the next term: ${seq.join(', ')}, …` }, answer: { value: fix(a * ratio ** 4) },
      hint: 'The differences are not equal. Try dividing a term by the one before it.',
      explanation: `Each term is ${ratio === 0.5 ? 'divided by 2' : `multiplied by ${ratio}`}. Next: ${seq[3]} ${ratio === 0.5 ? '÷ 2' : `× ${ratio}`} = ${fix(a * ratio ** 4)}.` });
  }
  // nth term (generalisation) T_n = a + (n-1)d
  for (let i = 0; i < 14; i++) {
    const a = int(r, 1, 15); const d = pick(r, [2, 3, 4, 5, 6, 7]); const n = int(r, 8, 25);
    const seq = [0, 1, 2, 3].map((k) => a + k * d);
    out.push({ id: `seq-nth-${i}`, sub: '1.3', concept: 'mt.f2.1.nth_term', type: 'numeric',
      difficulty: i < 6 ? 3 : 4, pool: i % 2 ? 'assessment' : 'practice', marks: 2,
      prompt: { text: `The sequence ${seq.join(', ')}, … follows a pattern.\nFind the ${n}th term, T${toSub(n)}.` },
      answer: { value: a + (n - 1) * d },
      hint: `Write the rule as Tₙ = first term + (n − 1) × difference.`,
      explanation: `First term a = ${a}, difference d = ${d}.\nTₙ = ${a} + (n − 1)(${d})\nT${toSub(n)} = ${a} + (${n} − 1)(${d}) = ${a} + ${(n - 1) * d} = ${a + (n - 1) * d}.` });
  }
  // Pattern rule identification (MCQ)
  for (let i = 0; i < 8; i++) {
    const a = int(r, 2, 20); const d = pick(r, [3, 4, 5, 6, 7]);
    const seq = [0, 1, 2, 3].map((k) => a + k * d);
    const correct = `Add ${d} to the previous number`;
    const { options, correct: c } = shuffleWithAnswer(r, correct,
      [`Add ${d + 1} to the previous number`, `Multiply the previous number by ${d}`, `Subtract ${d} from the previous number`]);
    out.push({ id: `seq-rule-${i}`, sub: '1.1', concept: 'mt.f2.1.pattern_rule', type: 'mcq', difficulty: 1,
      pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `Which statement describes the pattern of ${seq.join(', ')}, …?`, options }, answer: { correct: c },
      hint: 'Subtract the first number from the second number.',
      explanation: `${seq[1]} − ${seq[0]} = ${d}, ${seq[2]} − ${seq[1]} = ${d}. The pattern is "add ${d}".` });
  }
  // Which term number has a value (inverse)
  for (let i = 0; i < 6; i++) {
    const a = int(r, 1, 9); const d = pick(r, [2, 3, 4, 5]); const n = int(r, 10, 30); const v = a + (n - 1) * d;
    out.push({ id: `seq-which-${i}`, sub: '1.3', concept: 'mt.f2.1.term_position', type: 'numeric', difficulty: 4,
      pool: i % 2 ? 'assessment' : 'practice', marks: 2,
      prompt: { text: `In the sequence ${[0, 1, 2, 3].map((k) => a + k * d).join(', ')}, …, which term has the value ${v}?` },
      answer: { value: n }, hint: `Solve ${a} + (n − 1)(${d}) = ${v} for n.`,
      explanation: `${a} + (n − 1)(${d}) = ${v}\n(n − 1)(${d}) = ${v - a}\nn − 1 = ${(v - a) / d}\nn = ${n}. It is the ${n}th term.` });
  }
  return out;
}
const toSub = (n: number) => String(n).split('').map((c) => '₀₁₂₃₄₅₆₇₈₉'[Number(c)]).join('');

const ch1Fixed: QuestionDef[] = [
  { id: 'pas-1', sub: '1.1', concept: 'mt.f2.1.pascal', type: 'mcq', difficulty: 2, pool: 'practice',
    prompt: { text: 'In Pascal\'s Triangle, each number is found by…', options: ['adding the two numbers directly above it', 'multiplying the two numbers above it', 'doubling the number on its left', 'adding 1 to the number above it'] },
    answer: { correct: 0 }, hint: 'Look at row 1 2 1 and row 1 3 3 1.',
    explanation: 'Each inside number is the sum of the two numbers just above it, e.g. 1 + 2 = 3.' },
  { id: 'pas-2', sub: '1.1', concept: 'mt.f2.1.pascal', type: 'fill', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Complete the next row of Pascal\'s Triangle after 1 4 6 4 1. Write the numbers separated by spaces.' },
    answer: { accept: ['1 5 10 10 5 1', '1,5,10,10,5,1', '1, 5, 10, 10, 5, 1'] },
    explanation: '1, 1+4=5, 4+6=10, 6+4=10, 4+1=5, 1 → 1 5 10 10 5 1.' },
  { id: 'fib-1', sub: '1.1', concept: 'mt.f2.1.fibonacci', type: 'numeric', difficulty: 2, pool: 'practice',
    prompt: { text: 'Fibonacci numbers: 1, 1, 2, 3, 5, 8, 13, … What is the next number?' }, answer: { value: 21 },
    hint: 'Add the two numbers before it.', explanation: '8 + 13 = 21. Each Fibonacci number is the sum of the two before it.' },
  { id: 'fib-2', sub: '1.1', concept: 'mt.f2.1.fibonacci', type: 'numeric', difficulty: 3, pool: 'assessment',
    prompt: { text: 'In a Fibonacci sequence 2, 3, 5, 8, x, 21, … find x.' }, answer: { value: 13 },
    explanation: '5 + 8 = 13, and 8 + 13 = 21 ✓.' },
  { id: 'fib-3', sub: '1.1', concept: 'mt.f2.1.fibonacci', type: 'numeric', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Fibonacci: 1, 1, 2, 3, 5, 8, 13, 21, 34, … What is the 11th number?' }, answer: { value: 89 },
    explanation: '10th = 21 + 34 = 55, 11th = 34 + 55 = 89.' },
  { id: 'odd-1', sub: '1.1', concept: 'mt.f2.1.number_sets', type: 'tf', difficulty: 1, pool: 'practice',
    prompt: { text: 'True or false: the pattern of odd numbers 1, 3, 5, 7, … is "add 2".' }, answer: { correct: true },
    explanation: 'Each odd number is 2 more than the one before it.' },
  { id: 'odd-2', sub: '1.1', concept: 'mt.f2.1.number_sets', type: 'tf', difficulty: 1, pool: 'assessment',
    prompt: { text: 'True or false: the even numbers 2, 4, 6, 8, … form a pattern "multiply by 2".' }, answer: { correct: false },
    explanation: '2 × 2 = 4 but 4 × 2 = 8, not 6. The pattern is "add 2".' },
  { id: 'dots-1', sub: '1.1', concept: 'mt.f2.1.shape_pattern', type: 'numeric', difficulty: 2, pool: 'practice',
    prompt: { text: 'A dot pattern has 1, 3, 6, 10 dots in its first four diagrams (triangular numbers). How many dots in diagram 5?' },
    answer: { value: 15 }, hint: 'The increases are +2, +3, +4, …',
    explanation: 'The increase grows by 1 each time: +2, +3, +4, so next is +5. 10 + 5 = 15.' },
  { id: 'dots-2', sub: '1.1', concept: 'mt.f2.1.shape_pattern', type: 'numeric', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Square numbers: 1, 4, 9, 16, … What is the 7th square number?' }, answer: { value: 49 },
    explanation: 'The nth square number is n × n, so 7 × 7 = 49.' },
  { id: 'seqdef-1', sub: '1.2', concept: 'mt.f2.1.sequence_def', type: 'mcq', difficulty: 1, pool: 'practice',
    prompt: { text: 'Which of these is a sequence?', options: ['5, 9, 13, 17, …', '3, 8, 2, 11, …', '7, 1, 9, 4, …', '2, 9, 5, 5, …'] },
    answer: { correct: 0 }, explanation: 'A sequence is a set of numbers arranged by a pattern. 5, 9, 13, 17 follows "add 4".' },
  { id: 'seqdef-2', sub: '1.2', concept: 'mt.f2.1.sequence_def', type: 'mcq', difficulty: 2, pool: 'assessment',
    prompt: { text: 'Which list is NOT a sequence?', options: ['4, 7, 10, 13', '40, 20, 10, 5', '6, 2, 9, 1', '1, 4, 9, 16'] },
    answer: { correct: 2 }, explanation: '6, 2, 9, 1 has no consistent pattern, so it is not a sequence.' },
  { id: 'order-1', sub: '1.2', concept: 'mt.f2.1.arith_next', type: 'order', difficulty: 2, pool: 'practice',
    prompt: { text: 'Arrange these numbers to form a sequence with pattern "subtract 6", starting from the largest.', items: ['30', '18', '24', '12', '6'] },
    answer: { order: ['30', '24', '18', '12', '6'] }, explanation: '30 − 6 = 24, 24 − 6 = 18, 18 − 6 = 12, 12 − 6 = 6.' },
  { id: 'gen-alg-1', sub: '1.3', concept: 'mt.f2.1.nth_rule', type: 'mcq', difficulty: 4, pool: 'practice',
    prompt: { text: 'Which expression gives the nth term of 3, 7, 11, 15, …?', options: ['4n − 1', '4n + 3', '3n + 4', 'n + 4'] },
    answer: { correct: 0 }, hint: 'Test n = 1: which expression gives 3?',
    explanation: 'd = 4, a = 3. Tₙ = 3 + (n − 1)(4) = 4n − 1. Check: n = 2 → 7 ✓.' },
  { id: 'gen-alg-2', sub: '1.3', concept: 'mt.f2.1.nth_rule', type: 'mcq', difficulty: 4, pool: 'assessment',
    prompt: { text: 'The nth term of a sequence is 5n + 2. What are its first three terms?', options: ['7, 12, 17', '5, 10, 15', '2, 7, 12', '7, 9, 11'] },
    answer: { correct: 0 }, explanation: 'n = 1: 5 + 2 = 7; n = 2: 12; n = 3: 17.' },
  { id: 'gen-alg-3', sub: '1.3', concept: 'mt.f2.1.nth_rule', type: 'mcq', difficulty: 5, pool: 'assessment', marks: 2,
    prompt: { text: 'Which expression gives the nth term of 20, 17, 14, 11, …?', options: ['23 − 3n', '20 − 3n', '3n + 17', '17 − 3n'] },
    answer: { correct: 0 }, explanation: 'a = 20, d = −3. Tₙ = 20 + (n − 1)(−3) = 23 − 3n. Check n = 1 → 20 ✓.' },
  { id: 'gen-alg-4', sub: '1.3', concept: 'mt.f2.1.nth_rule', type: 'mcq', difficulty: 4, pool: 'practice',
    prompt: { text: 'Which expression gives the nth term of 6, 11, 16, 21, …?', options: ['5n + 1', '6n', '5n + 6', 'n + 5'] },
    answer: { correct: 0 }, explanation: 'd = 5, so Tₙ = 6 + (n − 1)(5) = 5n + 1.' },
];

// ------------------------------------------------------------ Chapter 2 generators
function genAlgebraQuestions(): QuestionDef[] {
  const r = rng(202); const out: QuestionDef[] = [];
  // Expand a(b x + c)
  for (let i = 0; i < 10; i++) {
    const a = pick(r, [2, 3, 4, 5, -2, -3]); const b = pick(r, [1, 2, 3, 5]); const c = pick(r, [-6, -4, -1, 2, 3, 7]);
    const correct = `${term(a * b, 'x')} ${sgn(a * c)}`;
    const { options, correct: k } = shuffleWithAnswer(r, correct,
      [`${term(a * b, 'x')} ${sgn(c)}`, `${term(b, 'x')} ${sgn(a * c)}`, `${term(a * b, 'x')} ${sgn(-a * c)}`, `${term(a + b, 'x')} ${sgn(a + c)}`]);
    out.push({ id: `exp1-${i}`, sub: '2.1', concept: 'mt.f2.2.expand_single', type: 'mcq', difficulty: i < 4 ? 1 : 2,
      pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `Expand: ${a}(${term(b, 'x')} ${sgn(c)})`, options }, answer: { correct: k },
      hint: 'Multiply the number outside by EACH term inside the bracket.',
      explanation: `${a} × ${term(b, 'x')} = ${term(a * b, 'x')} and ${a} × (${c}) = ${a * c}.\nAnswer: ${correct}.` });
  }
  // Expand (x + p)(x + q)
  for (let i = 0; i < 10; i++) {
    const p = pick(r, [-5, -3, -2, -1, 1, 2, 3, 4, 6]); const q = pick(r, [-4, -2, 1, 2, 3, 5, 7]);
    const mid = p + q; const last = p * q;
    const fmt = (m: number, l: number) => `x² ${m === 0 ? '' : `${m < 0 ? '−' : '+'} ${Math.abs(m) === 1 ? '' : Math.abs(m)}x `}${sgn(l)}`.replace(/\s+/g, ' ');
    const correct = fmt(mid, last);
    const { options, correct: k } = shuffleWithAnswer(r, correct, [fmt(mid, p + q), fmt(p * q, mid), fmt(-mid, last), `x² ${sgn(last)}`]);
    out.push({ id: `exp2-${i}`, sub: '2.1', concept: 'mt.f2.2.expand_double', type: 'mcq', difficulty: i < 5 ? 2 : 3,
      pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `Expand: (x ${sgn(p)})(x ${sgn(q)})`, options }, answer: { correct: k },
      hint: 'Use FOIL: First, Outer, Inner, Last.',
      explanation: `First: x × x = x²\nOuter + Inner: ${q}x + ${p}x = ${mid}x\nLast: (${p}) × (${q}) = ${last}\nAnswer: ${correct}.` });
  }
  // Common factor
  for (let i = 0; i < 10; i++) {
    const f = pick(r, [2, 3, 4, 5, 6]); const a = pick(r, [1, 2, 3, 5, 7]); const b = pick(r, [1, 2, 3, 5]);
    if (a === b) continue;
    const correct = `${f}(${term(a, 'x')} + ${term(b, 'y')})`;
    const { options, correct: k } = shuffleWithAnswer(r, correct,
      [`${f}(${term(a * f, 'x')} + ${term(b, 'y')})`, `${f * a}(x + ${term(b, 'y')})`, `x(${f * a} + ${term(f * b, 'y')})`]);
    out.push({ id: `fac1-${i}`, sub: '2.2', concept: 'mt.f2.2.common_factor', type: 'mcq', difficulty: 2,
      pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `Factorise completely: ${term(f * a, 'x')} + ${term(f * b, 'y')}`, options }, answer: { correct: k },
      hint: 'What is the highest number that divides both terms?',
      explanation: `HCF of ${f * a} and ${f * b} is ${f}. ${term(f * a, 'x')} + ${term(f * b, 'y')} = ${correct}.` });
  }
  // Difference of two squares
  for (let i = 0; i < 8; i++) {
    const a = pick(r, [1, 2, 3, 4, 5]); const b = pick(r, [1, 2, 3, 5, 6, 7, 9]);
    const A = a === 1 ? 'x' : `${a}x`;
    const correct = `(${A} + ${b})(${A} − ${b})`;
    const { options, correct: k } = shuffleWithAnswer(r, correct, [`(${A} − ${b})²`, `(${A} + ${b})²`, `(${A} − ${b * b})(${A} + 1)`]);
    out.push({ id: `fac2-${i}`, sub: '2.2', concept: 'mt.f2.2.diff_squares', type: 'mcq', difficulty: 3,
      pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `Factorise: ${a * a === 1 ? '' : a * a}x² − ${b * b}`, options }, answer: { correct: k },
      hint: 'a² − b² = (a + b)(a − b).',
      explanation: `${a * a === 1 ? '' : a * a}x² = (${A})² and ${b * b} = ${b}². Using a² − b² = (a + b)(a − b): ${correct}.` });
  }
  // Factorise x² + bx + c (numeric: find the pair)
  for (let i = 0; i < 8; i++) {
    const p = pick(r, [1, 2, 3, 4, 5]); const q = pick(r, [2, 3, 6, 7]);
    if (p === q) continue;
    const correct = `(x + ${p})(x + ${q})`;
    const { options, correct: k } = shuffleWithAnswer(r, correct, [`(x + ${p * q})(x + 1)`, `(x − ${p})(x − ${q})`, `(x + ${p + q})(x + ${p})`]);
    out.push({ id: `fac3-${i}`, sub: '2.2', concept: 'mt.f2.2.trinomial', type: 'mcq', difficulty: 4,
      pool: i % 2 ? 'assessment' : 'practice', marks: 2,
      prompt: { text: `Factorise: x² + ${p + q}x + ${p * q}`, options }, answer: { correct: k },
      hint: `Find two numbers that multiply to ${p * q} and add to ${p + q}.`,
      explanation: `${p} × ${q} = ${p * q} and ${p} + ${q} = ${p + q}. So x² + ${p + q}x + ${p * q} = ${correct}.` });
  }
  // Algebraic fractions: same denominator
  for (let i = 0; i < 8; i++) {
    const a = int(r, 1, 6); const b = int(r, 1, 6); const d = pick(r, [3, 5, 7, 9]);
    out.push({ id: `frac1-${i}`, sub: '2.3', concept: 'mt.f2.2.frac_same_den', type: 'mcq', difficulty: 2,
      pool: i % 2 ? 'assessment' : 'practice',
      prompt: { text: `Simplify: ${a}x/${d} + ${b}x/${d}`, ...(() => { const s = shuffleWithAnswer(r, `${a + b}x/${d}`, [`${a + b}x/${2 * d}`, `${a * b}x/${d}`, `${a + b}x²/${d}`]); return { options: s.options }; })() },
      answer: { correct: 0 }, // fixed below
      explanation: `Same denominator: add the numerators. ${a}x + ${b}x = ${a + b}x, so the answer is ${a + b}x/${d}.` });
    const q = out[out.length - 1]; q.answer = { correct: q.prompt.options!.indexOf(`${a + b}x/${d}`) };
  }
  // Algebraic fractions: simplify by cancelling a factor
  for (let i = 0; i < 6; i++) {
    const k = pick(r, [2, 3, 4, 5]); const c = pick(r, [1, 2, 3]);
    const correct = `${k}`;
    const s = shuffleWithAnswer(r, correct, [`${k}x`, `${k + c}`, `x + ${c}`]);
    out.push({ id: `frac2-${i}`, sub: '2.3', concept: 'mt.f2.2.frac_cancel', type: 'mcq', difficulty: 4,
      pool: i % 2 ? 'assessment' : 'practice', marks: 2,
      prompt: { text: `Simplify: (${k}x + ${k * c}) / (x + ${c})`, options: s.options }, answer: { correct: s.correct },
      hint: 'Factorise the numerator first, then cancel the common bracket.',
      explanation: `${k}x + ${k * c} = ${k}(x + ${c}). So ${k}(x + ${c}) / (x + ${c}) = ${k}.` });
  }
  return out;
}

const ch2Fixed: QuestionDef[] = [
  { id: 'kw-1', sub: '2.1', concept: 'mt.f2.2.expand_square', type: 'mcq', difficulty: 3, pool: 'practice',
    prompt: { text: 'Expand (x + 3)².', options: ['x² + 6x + 9', 'x² + 9', 'x² + 3x + 9', '2x + 6'] }, answer: { correct: 0 },
    hint: '(x + 3)² means (x + 3)(x + 3).', explanation: '(x + 3)(x + 3) = x² + 3x + 3x + 9 = x² + 6x + 9. Common mistake: x² + 9 forgets the middle term.' },
  { id: 'kw-2', sub: '2.1', concept: 'mt.f2.2.expand_square', type: 'mcq', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Expand (2x − 1)².', options: ['4x² − 4x + 1', '4x² + 1', '4x² − 2x + 1', '2x² − 4x + 1'] }, answer: { correct: 0 },
    explanation: '(2x − 1)(2x − 1) = 4x² − 2x − 2x + 1 = 4x² − 4x + 1.' },
  { id: 'kw-3', sub: '2.1', concept: 'mt.f2.2.expand_square', type: 'mcq', difficulty: 4, pool: 'assessment',
    prompt: { text: 'Expand and simplify: (x + 4)² − (x + 2)(x − 2)', options: ['8x + 20', '8x + 12', '2x² + 8x + 12', '8x + 16'] }, answer: { correct: 0 }, marks: 2,
    explanation: '(x + 4)² = x² + 8x + 16. (x + 2)(x − 2) = x² − 4. Subtract: x² + 8x + 16 − x² + 4 = 8x + 20.' },
  { id: 'grp-1', sub: '2.2', concept: 'mt.f2.2.grouping', type: 'mcq', difficulty: 5, pool: 'assessment', marks: 2,
    prompt: { text: 'Factorise: ax + ay + bx + by', options: ['(a + b)(x + y)', '(a + x)(b + y)', 'ab(x + y)', '(a + y)(b + x)'] }, answer: { correct: 0 },
    explanation: 'Group: a(x + y) + b(x + y) = (a + b)(x + y).' },
  { id: 'grp-2', sub: '2.2', concept: 'mt.f2.2.grouping', type: 'mcq', difficulty: 5, pool: 'practice',
    prompt: { text: 'Factorise: 2p + 2q + rp + rq', options: ['(2 + r)(p + q)', '2r(p + q)', '(2 + p)(r + q)', '(p + q)²'] }, answer: { correct: 0 },
    hint: 'Group the first two terms and the last two terms.', explanation: '2(p + q) + r(p + q) = (2 + r)(p + q).' },
  { id: 'fdef-1', sub: '2.2', concept: 'mt.f2.2.factor_def', type: 'tf', difficulty: 1, pool: 'practice',
    prompt: { text: 'True or false: factorisation is the reverse process of expansion.' }, answer: { correct: true },
    explanation: 'Expansion removes brackets; factorisation writes an expression as a product of factors (puts brackets back).' },
  { id: 'fdef-2', sub: '2.2', concept: 'mt.f2.2.factor_def', type: 'tf', difficulty: 2, pool: 'assessment',
    prompt: { text: 'True or false: 3(x + 2) is the complete factorisation of 3x + 6.' }, answer: { correct: true },
    explanation: '3 is the HCF of 3x and 6, and x + 2 has no further common factor.' },
  { id: 'fdiv-1', sub: '2.3', concept: 'mt.f2.2.frac_multiply', type: 'mcq', difficulty: 4, pool: 'practice',
    prompt: { text: 'Simplify: (3x/4) × (8/9x)', options: ['2/3', '24x/36x', '3/2', '2x/3'] }, answer: { correct: 0 },
    hint: 'Cancel common factors before multiplying.', explanation: '(3x × 8)/(4 × 9x) = 24x/36x = 2/3 (x cancels; 24/36 = 2/3).' },
  { id: 'fdiv-2', sub: '2.3', concept: 'mt.f2.2.frac_multiply', type: 'mcq', difficulty: 4, pool: 'assessment',
    prompt: { text: 'Simplify: (5/x) ÷ (10/x²)', options: ['x/2', '2/x', '50/x³', 'x²/2'] }, answer: { correct: 0 },
    explanation: 'Dividing = multiply by the reciprocal: 5/x × x²/10 = 5x²/10x = x/2.' },
  { id: 'fdiff-1', sub: '2.3', concept: 'mt.f2.2.frac_diff_den', type: 'mcq', difficulty: 4, pool: 'practice',
    prompt: { text: 'Simplify: 1/2 + 1/x', options: ['(x + 2)/2x', '2/(2 + x)', '1/(2 + x)', '(x + 1)/2x'] }, answer: { correct: 0 },
    hint: 'Use a common denominator 2x.', explanation: '1/2 = x/2x and 1/x = 2/2x. Sum = (x + 2)/2x.' },
  { id: 'fdiff-2', sub: '2.3', concept: 'mt.f2.2.frac_diff_den', type: 'mcq', difficulty: 5, pool: 'assessment', marks: 2,
    prompt: { text: 'Simplify: 3/a − 2/b', options: ['(3b − 2a)/ab', '1/(a − b)', '(3a − 2b)/ab', '1/ab'] }, answer: { correct: 0 },
    explanation: 'Common denominator ab: 3b/ab − 2a/ab = (3b − 2a)/ab.' },
];

// ------------------------------------------------------------ chapters
const ch1: ChapterDef = {
  number: 1, title_ms: 'Pola dan Jujukan', title_en: 'Patterns and Sequences', verification: 'source_corroborated',
  source_note: 'Chapter title corroborated by KSSM Matematik Tingkatan 2 textbook listings and DSKP. Subchapter wording to be checked against the printed textbook.',
  intro: {
    why: 'Patterns are everywhere — in floor tiles, music beats, savings plans and even sunflower seeds. Spotting a pattern lets you predict what comes next without counting everything one by one.',
    overview: 'You will learn to recognise patterns, describe sequences in words and numbers, and write a general rule (the nth term) to find any term quickly.',
    objectives: ['Recognise and describe patterns of number sets and objects', 'Explain the meaning of a sequence', 'Identify and describe the pattern of a sequence', 'Complete and extend sequences', 'Make generalisations about patterns using numbers, words and algebraic expressions', 'Determine specific terms of a sequence'],
    keyConcepts: ['Pattern (pola)', 'Sequence (jujukan)', 'Term (sebutan)', 'Common difference', 'nth term Tₙ'],
    alt: 'Pola ada di mana-mana. Dalam bab ini, anda akan mengenal pasti pola, memahami jujukan dan menulis rumus umum sebutan ke-n.',
  },
  recap: {
    summary: ['A pattern is a list of numbers or objects arranged by a rule.', 'A sequence is a set of numbers or objects that follow a certain pattern.', 'An arithmetic pattern adds/subtracts the same number; a geometric pattern multiplies/divides by the same number.', 'For "add d" sequences: Tₙ = a + (n − 1)d.'],
    facts: ['Pascal\'s Triangle: each number = sum of the two above.', 'Fibonacci: each number = sum of the two before (1, 1, 2, 3, 5, 8 …).', 'Check your rule by substituting n = 1 and n = 2.'],
    formulas: ['Tₙ = a + (n − 1)d', 'Odd numbers: Tₙ = 2n − 1', 'Square numbers: Tₙ = n²'],
    memory: ['"A Dog Never Lies": Tₙ = A + (n − 1)D', 'Fibonacci = "Friends Add the Two Before"'],
    mindmap: { kind: 'tree', root: 'Patterns & Sequences', children: [
      { label: 'Patterns', children: ['Odd/even numbers', 'Pascal\'s Triangle', 'Fibonacci', 'Shape patterns'] },
      { label: 'Sequences', children: ['Add/subtract', 'Multiply/divide', 'Complete & extend'] },
      { label: 'Generalisation', children: ['Words', 'Tₙ = a + (n − 1)d', 'Find specific terms'] }] },
  },
  glossary: [
    { term: 'Pattern', meaning: 'An arrangement of numbers or objects that follows a rule.', meaning_alt: 'Pola' },
    { term: 'Sequence', meaning: 'A set of numbers or objects arranged following a certain pattern.', meaning_alt: 'Jujukan' },
    { term: 'Term', meaning: 'Each number in a sequence.', meaning_alt: 'Sebutan' },
    { term: 'Common difference', meaning: 'The fixed amount added each time in an arithmetic sequence.', meaning_alt: 'Beza sepunya' },
  ],
  subchapters: [
    { number: '1.1', title_ms: 'Pola', title_en: 'Patterns', verification: 'source_corroborated', lang: 'en', lesson: [
      { type: 'concept', title: 'What is a pattern?', body: 'A **pattern** is a list of numbers or objects that follows a **rule**. If you know the rule, you can predict what comes next.', alt: '**Pola** ialah susunan nombor atau objek yang mengikut suatu **peraturan**.', visual: { kind: 'pattern', items: ['🔺', '🔵', '🔺', '🔵', '🔺'], next: '🔵', caption: 'Rule: triangle, circle, repeat' } },
      { type: 'concept', title: 'Number patterns', body: 'Odd numbers **1, 3, 5, 7, …** follow the rule "**add 2**". Even numbers **2, 4, 6, 8, …** also "add 2", but start at 2.', alt: 'Nombor ganjil: tambah 2. Nombor genap: tambah 2 bermula dengan 2.', visual: { kind: 'flow', steps: ['1', '+2 → 3', '+2 → 5', '+2 → 7'] } },
      { type: 'concept', title: 'Pascal\'s Triangle', body: 'Start with 1 at the top. Every inside number is the **sum of the two numbers directly above it**. The edges are always 1.', alt: 'Segi Tiga Pascal: setiap nombor ialah hasil tambah dua nombor di atasnya.', visual: { kind: 'table', head: [], rows: [['', '', '', '1', '', '', ''], ['', '', '1', '', '1', '', ''], ['', '1', '', '2', '', '1', ''], ['1', '', '3', '', '3', '', '1']], caption: '1 + 2 = 3' } },
      { type: 'concept', title: 'Fibonacci numbers', body: '**1, 1, 2, 3, 5, 8, 13, …** Each number is the **sum of the two numbers before it**: 5 + 8 = 13.', alt: 'Nombor Fibonacci: setiap nombor ialah hasil tambah dua nombor sebelumnya.' },
      { type: 'realworld', title: 'Patterns in nature', body: 'Count the petals on many flowers or the spirals on a pineapple — you often get Fibonacci numbers like 5, 8 or 13!', alt: 'Kelopak bunga dan lingkaran nanas sering menunjukkan nombor Fibonacci.', visual: { kind: 'emoji', text: '🌻 🍍 🐚' } },
      { type: 'concept', title: 'Shape patterns', body: 'Dot patterns can grow too. Triangular numbers **1, 3, 6, 10** grow by +2, +3, +4 …', visual: { kind: 'dots', rows: [1, 2, 3, 4], caption: '10 dots in the 4th triangle' } },
      { type: 'check', qid: 'f2-mt-01-q-pas-1' },
      { type: 'check', qid: 'f2-mt-01-q-dots-1' },
      { type: 'memory', title: 'Memory trick', body: 'Fibonacci = **"Friends Add the Two Before"**. Pascal = **"Parents Add the Two Above"**.' },
    ] },
    { number: '1.2', title_ms: 'Jujukan', title_en: 'Sequences', verification: 'source_corroborated', lang: 'en', lesson: [
      { type: 'concept', title: 'What is a sequence?', body: 'A **sequence** is a set of numbers or objects arranged according to a **pattern**. Each number in it is called a **term**.', alt: '**Jujukan** ialah set nombor atau objek yang disusun mengikut suatu pola. Setiap nombor dipanggil **sebutan**.', visual: { kind: 'boxes', terms: ['T₁ = 4', 'T₂ = 7', 'T₃ = 10', 'T₄ = 13'] } },
      { type: 'term', term: 'Term (sebutan)', meaning: 'One number in a sequence. T₁ is the first term, T₂ the second, and so on.', alt: 'Sebutan pertama ditulis T₁.' },
      { type: 'concept', title: 'Describing the pattern', body: 'Find the change between neighbouring terms.\n• Same difference each time → **add/subtract** pattern.\n• Same ratio each time → **multiply/divide** pattern.', visual: { kind: 'flow', steps: ['3', '×2 → 6', '×2 → 12', '×2 → 24'], caption: 'A multiply-by-2 sequence' } },
      { type: 'example', title: 'Worked example', problem: 'Complete the sequence: 45, 38, 31, ___, ___', steps: ['Find the difference: 38 − 45 = −7, 31 − 38 = −7.', 'The pattern is "subtract 7".', '31 − 7 = 24, then 24 − 7 = 17.'], answer: '45, 38, 31, 24, 17', alt: 'Pola: tolak 7.' },
      { type: 'check', qid: 'f2-mt-01-q-seq-next-0' },
      { type: 'check', qid: 'f2-mt-01-q-seqdef-1' },
      { type: 'realworld', title: 'Saving pocket money', body: 'Aina saves RM5 every week, starting with RM20. Her savings form the sequence 20, 25, 30, 35, … — an "add 5" sequence.', alt: 'Simpanan Aina: 20, 25, 30, 35 — tambah 5.' },
    ] },
    { number: '1.3', title_ms: 'Pola dan Jujukan', title_en: 'Patterns and Sequences', verification: 'needs_review', lang: 'en', lesson: [
      { type: 'concept', title: 'Making a generalisation', body: 'Instead of listing every term, we write a **rule** that works for **any** term number n. This is called a **generalisation**.', alt: 'Generalisasi ialah rumus yang boleh digunakan untuk mana-mana sebutan.' },
      { type: 'concept', title: 'The nth term', body: 'For a sequence that adds the same number **d** each time and starts with **a**:\n**Tₙ = a + (n − 1)d**', alt: 'Sebutan ke-n: Tₙ = a + (n − 1)d', visual: { kind: 'table', head: ['n', '1', '2', '3', 'n'], rows: [['Tₙ', 'a', 'a + d', 'a + 2d', 'a + (n − 1)d']] } },
      { type: 'example', title: 'Find the 20th term', problem: 'Sequence: 5, 8, 11, 14, … Find T₂₀.', steps: ['a = 5, d = 8 − 5 = 3', 'Tₙ = 5 + (n − 1)(3) = 3n + 2', 'T₂₀ = 3(20) + 2 = 62', 'Check: n = 1 gives 5 ✓'], answer: 'T₂₀ = 62' },
      { type: 'example', title: 'Which term is it?', problem: 'In 5, 8, 11, 14, …, which term equals 50?', steps: ['3n + 2 = 50', '3n = 48', 'n = 16'], answer: 'The 16th term' },
      { type: 'check', qid: 'f2-mt-01-q-seq-nth-0' },
      { type: 'check', qid: 'f2-mt-01-q-gen-alg-1' },
      { type: 'memory', title: 'Remember', body: '**"A Dog Never Lies"** → Tₙ = **A** + (**n** − 1)**D**. Always test your rule with n = 1.' },
    ] },
  ],
  questions: [...ch1Fixed, ...genSequenceQuestions()],
};

const ch2: ChapterDef = {
  number: 2, title_ms: 'Pemfaktoran dan Pecahan Algebra', title_en: 'Factorisation and Algebraic Fractions', verification: 'source_corroborated',
  source_note: 'Chapter title corroborated by DSKP/textbook listings. Subchapter titles are from the KSSM structure as commonly published and need checking against the printed textbook.',
  intro: {
    why: 'Expanding and factorising are the "undo" buttons of algebra. They make complicated expressions simpler, and you will use them in every algebra chapter until SPM.',
    overview: 'You will expand brackets, factorise expressions in several ways, and add, subtract, multiply and divide algebraic fractions.',
    objectives: ['Explain the meaning of expansion of two algebraic expressions', 'Expand two algebraic expressions', 'Explain the meaning of factorisation', 'Factorise algebraic expressions using various methods', 'Perform addition, subtraction, multiplication and division of algebraic expressions involving fractions'],
    keyConcepts: ['Expansion (kembangan)', 'Factor (faktor)', 'HCF', 'Difference of two squares', 'Algebraic fraction'],
    alt: 'Kembangan dan pemfaktoran ialah proses songsang. Anda juga akan mempermudahkan pecahan algebra.',
  },
  recap: {
    summary: ['Expansion multiplies out brackets.', 'Factorisation writes an expression as a product of factors — the reverse of expansion.', 'Algebraic fractions follow the same rules as number fractions.'],
    facts: ['(a + b)² = a² + 2ab + b² (don\'t forget the middle term!)', 'a² − b² = (a + b)(a − b)', 'Always take out the HCF first.'],
    formulas: ['a(b + c) = ab + ac', '(a + b)(c + d) = ac + ad + bc + bd', '(a + b)² = a² + 2ab + b²', '(a − b)² = a² − 2ab + b²', 'a² − b² = (a + b)(a − b)'],
    memory: ['FOIL = First, Outer, Inner, Last', 'Factorising order: HCF → difference of squares → trinomial → grouping'],
    mindmap: { kind: 'tree', root: 'Factorisation & Algebraic Fractions', children: [
      { label: 'Expansion', children: ['Single bracket', 'Two brackets (FOIL)', 'Perfect squares'] },
      { label: 'Factorisation', children: ['HCF', 'a² − b²', 'x² + bx + c', 'Grouping'] },
      { label: 'Algebraic fractions', children: ['+ − (common denominator)', '× ÷ (cancel first)'] }] },
  },
  glossary: [
    { term: 'Expansion', meaning: 'Multiplying out an expression to remove the brackets.', meaning_alt: 'Kembangan' },
    { term: 'Factorisation', meaning: 'Writing an expression as a product of its factors.', meaning_alt: 'Pemfaktoran' },
    { term: 'HCF', meaning: 'Highest common factor — the biggest factor shared by all terms.', meaning_alt: 'FSTB (faktor sepunya terbesar)' },
  ],
  subchapters: [
    { number: '2.1', title_ms: 'Kembangan', title_en: 'Expansion', verification: 'needs_review', lang: 'en', lesson: [
      { type: 'concept', title: 'What is expansion?', body: '**Expansion** means multiplying out the brackets. Multiply the term outside by **every** term inside.', alt: '**Kembangan** bermaksud mendarab setiap sebutan dalam kurungan.', visual: { kind: 'flow', steps: ['3(x + 4)', '3 × x + 3 × 4', '3x + 12'] } },
      { type: 'example', title: 'Single bracket', problem: 'Expand −2(5x − 3)', steps: ['−2 × 5x = −10x', '−2 × (−3) = +6', 'Negative × negative = positive!'], answer: '−10x + 6' },
      { type: 'concept', title: 'Two brackets: FOIL', body: '(a + b)(c + d): multiply **F**irst, **O**uter, **I**nner, **L**ast, then collect like terms.', visual: { kind: 'table', head: ['×', 'x', '+3'], rows: [['x', 'x²', '3x'], ['+2', '2x', '6']], caption: '(x + 2)(x + 3) = x² + 5x + 6' } },
      { type: 'example', title: 'Perfect square', problem: 'Expand (x − 5)²', steps: ['(x − 5)(x − 5)', 'x² − 5x − 5x + 25', 'Collect: x² − 10x + 25'], answer: 'x² − 10x + 25' },
      { type: 'check', qid: 'f2-mt-02-q-exp1-0' },
      { type: 'check', qid: 'f2-mt-02-q-kw-1' },
      { type: 'realworld', title: 'Area of a bigger garden', body: 'A square garden of side x m is extended by 2 m on each side direction. New area = (x + 2)² = x² + 4x + 4 m².' },
      { type: 'memory', title: 'Don\'t fall into the trap', body: '(x + 3)² is **NOT** x² + 9. Always write it as two brackets first.' },
    ] },
    { number: '2.2', title_ms: 'Pemfaktoran', title_en: 'Factorisation', verification: 'needs_review', lang: 'en', lesson: [
      { type: 'concept', title: 'What is factorisation?', body: '**Factorisation** is the **reverse of expansion**: we write an expression as a product of factors.', alt: '**Pemfaktoran** ialah proses songsang kembangan.', visual: { kind: 'flow', steps: ['3x + 12', 'HCF = 3', '3(x + 4)'] } },
      { type: 'concept', title: 'Method 1: HCF', body: 'Find the **highest common factor** of all terms and take it outside the bracket.' },
      { type: 'example', title: 'Using HCF', problem: 'Factorise 6xy + 9y', steps: ['HCF of 6xy and 9y is 3y', '6xy ÷ 3y = 2x, 9y ÷ 3y = 3'], answer: '3y(2x + 3)' },
      { type: 'concept', title: 'Method 2: difference of two squares', body: '**a² − b² = (a + b)(a − b)**. Look for two perfect squares with a minus sign between them.', visual: { kind: 'flow', steps: ['x² − 49', 'x² − 7²', '(x + 7)(x − 7)'] } },
      { type: 'concept', title: 'Method 3: x² + bx + c', body: 'Find two numbers that **multiply to c** and **add to b**. Example: x² + 7x + 12 → 3 × 4 = 12, 3 + 4 = 7 → (x + 3)(x + 4).' },
      { type: 'concept', title: 'Method 4: grouping', body: 'With four terms, group in pairs: ax + ay + bx + by = a(x + y) + b(x + y) = (a + b)(x + y).' },
      { type: 'check', qid: 'f2-mt-02-q-fac1-0' },
      { type: 'check', qid: 'f2-mt-02-q-fac2-0' },
      { type: 'memory', title: 'Checklist', body: '**H**ow **D**o **T**wins **G**ame? → **H**CF, **D**ifference of squares, **T**rinomial, **G**rouping. Always check by expanding back.' },
    ] },
    { number: '2.3', title_ms: 'Ungkapan Algebra dan Hukum Operasi Asas Aritmetik', title_en: 'Algebraic Expressions and Laws of Basic Arithmetic Operations', verification: 'needs_review', lang: 'en', lesson: [
      { type: 'concept', title: 'Algebraic fractions', body: 'An **algebraic fraction** has an algebraic expression in the numerator or denominator, like **3/x** or **(x + 1)/4**. The rules are the same as for number fractions.' },
      { type: 'concept', title: 'Adding and subtracting', body: '**Same denominator:** add the numerators.\n**Different denominators:** make a common denominator first.', visual: { kind: 'flow', steps: ['1/2 + 1/x', 'x/2x + 2/2x', '(x + 2)/2x'] } },
      { type: 'example', title: 'Subtracting', problem: 'Simplify 5/3p − 1/6p', steps: ['Common denominator: 6p', '5/3p = 10/6p', '10/6p − 1/6p = 9/6p', 'Simplify: 3/2p'], answer: '3/2p' },
      { type: 'concept', title: 'Multiplying and dividing', body: '**Multiply:** cancel common factors, then multiply.\n**Divide:** multiply by the **reciprocal** (flip the second fraction).' },
      { type: 'example', title: 'Factorise, then cancel', problem: 'Simplify (x² − 9)/(x + 3)', steps: ['x² − 9 = (x + 3)(x − 3)', 'Cancel (x + 3)'], answer: 'x − 3' },
      { type: 'check', qid: 'f2-mt-02-q-frac1-0' },
      { type: 'check', qid: 'f2-mt-02-q-fdiv-1' },
      { type: 'memory', title: 'Remember', body: 'You can only cancel **factors** (things multiplied), never terms that are added. (x + 3)/3 ≠ x!' },
    ] },
  ],
  questions: [...ch2Fixed, ...genAlgebraQuestions()],
};

// Remaining chapters: titles corroborated; subchapter titles from the KSSM structure, pending textbook check.
const s = (number: string, ms: string, en: string) => ({ number, title_ms: ms, title_en: en, verification: 'needs_review' as const });
const rest: ChapterDef[] = [
  { number: 3, title_ms: 'Rumus Algebra', title_en: 'Algebraic Formulae', verification: 'source_corroborated', subchapters: [s('3.1', 'Rumus Algebra', 'Algebraic Formulae')] },
  { number: 4, title_ms: 'Poligon', title_en: 'Polygons', verification: 'source_corroborated', subchapters: [s('4.1', 'Poligon Sekata', 'Regular Polygons'), s('4.2', 'Sudut Pedalaman dan Sudut Peluaran Poligon', 'Interior Angles and Exterior Angles of Polygons')] },
  { number: 5, title_ms: 'Bulatan', title_en: 'Circles', verification: 'source_corroborated', subchapters: [s('5.1', 'Sifat-sifat Bulatan', 'Properties of Circles'), s('5.2', 'Sifat Simetri Perentas', 'Symmetry and Chords'), s('5.3', 'Lilitan dan Luas Bulatan', 'Circumference and Area of a Circle')] },
  { number: 6, title_ms: 'Bentuk Geometri Tiga Dimensi', title_en: 'Three-Dimensional Geometrical Shapes', verification: 'source_corroborated', subchapters: [s('6.1', 'Sifat Geometri Bentuk Tiga Dimensi', 'Geometric Properties of Three-Dimensional Shapes'), s('6.2', 'Bentangan Bentuk Tiga Dimensi', 'Nets of Three-Dimensional Shapes'), s('6.3', 'Luas Permukaan Bentuk Tiga Dimensi', 'Surface Area of Three-Dimensional Shapes'), s('6.4', 'Isi Padu Bentuk Tiga Dimensi', 'Volume of Three-Dimensional Shapes')] },
  { number: 7, title_ms: 'Koordinat', title_en: 'Coordinates', verification: 'source_corroborated', subchapters: [s('7.1', 'Jarak dalam Sistem Koordinat Cartes', 'Distance in the Cartesian Coordinate System'), s('7.2', 'Titik Tengah dalam Sistem Koordinat Cartes', 'Midpoint in the Cartesian Coordinate System'), s('7.3', 'Sistem Koordinat Cartes', 'The Cartesian Coordinate System')] },
  { number: 8, title_ms: 'Graf Fungsi', title_en: 'Graphs of Functions', verification: 'source_corroborated', subchapters: [s('8.1', 'Fungsi', 'Functions'), s('8.2', 'Graf Fungsi', 'Graphs of Functions')] },
  { number: 9, title_ms: 'Laju dan Pecutan', title_en: 'Speed and Acceleration', verification: 'source_corroborated', subchapters: [s('9.1', 'Laju', 'Speed'), s('9.2', 'Pecutan', 'Acceleration')] },
  { number: 10, title_ms: 'Kecerunan Garis Lurus', title_en: 'Gradient of a Straight Line', verification: 'source_corroborated', subchapters: [s('10.1', 'Kecerunan', 'Gradient')] },
  { number: 11, title_ms: 'Transformasi Isometri', title_en: 'Isometric Transformations', verification: 'source_corroborated', subchapters: [s('11.1', 'Transformasi', 'Transformations'), s('11.2', 'Translasi', 'Translation'), s('11.3', 'Pantulan', 'Reflection'), s('11.4', 'Putaran', 'Rotation'), s('11.5', 'Translasi, Pantulan dan Putaran sebagai Isometri', 'Translation, Reflection and Rotation as an Isometry'), s('11.6', 'Simetri Putaran', 'Rotational Symmetry')] },
  { number: 12, title_ms: 'Sukatan Kecenderungan Memusat', title_en: 'Measures of Central Tendencies', verification: 'source_corroborated', subchapters: [s('12.1', 'Sukatan Kecenderungan Memusat', 'Measures of Central Tendencies')] },
  { number: 13, title_ms: 'Kebarangkalian Mudah', title_en: 'Simple Probability', verification: 'source_corroborated', subchapters: [s('13.1', 'Kebarangkalian Eksperimen', 'Experimental Probability'), s('13.2', 'Kebarangkalian Teori yang Melibatkan Kesudahan Sama Boleh Jadi', 'Probability Theory Involving Equally Likely Outcomes'), s('13.3', 'Kebarangkalian Peristiwa Pelengkap', 'Probability of the Complement of an Event'), s('13.4', 'Kebarangkalian Mudah', 'Simple Probability')] },
];

export const matematik: SubjectDef = {
  code: 'mt', name_en: 'Mathematics', name_ms: 'Matematik', color: '#7C3AED', icon: 'calculator',
  instruction_langs: ['ms', 'en'], structure_basis: 'KSSM textbook chapters (13)',
  refs: [
    { kind: 'dskp', title: 'DSKP KSSM Matematik Tingkatan 2 (Bahagian Pembangunan Kurikulum, KPM)', note: 'Chapter sequence checked via search listings; full document not reachable from build environment.' },
    { kind: 'textbook', title: 'Buku Teks Matematik Tingkatan 2 KSSM (KPM)', note: '13 chapters: Pola dan Jujukan … Kebarangkalian Mudah.' },
  ],
  chapters: [ch1, ch2, ...rest],
};
