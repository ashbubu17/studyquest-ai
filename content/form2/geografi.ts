import type { SubjectDef, QuestionDef, ChapterDef } from '../types.ts';

function rng(seed: number) { let a = seed; return () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; }; }

// Generated scale calculations: map distance ↔ actual distance.
function genScale(): QuestionDef[] {
  const r = rng(77); const out: QuestionDef[] = [];
  const scales = [25000, 50000, 63360, 100000, 200000, 250000];
  for (let i = 0; i < 12; i++) {
    const sc = scales[Math.floor(r() * scales.length)]; const cm = [2, 3, 4, 5, 6, 7.5, 8][Math.floor(r() * 7)];
    const km = Number(((cm * sc) / 100000).toFixed(3));
    out.push({ id: `sk-calc-${i}`, sub: '1.1', concept: 'gg.f2.1.scale_calc', type: 'numeric', difficulty: i < 4 ? 2 : 3,
      pool: i % 2 ? 'assessment' : 'practice', marks: 2,
      prompt: { text: `Sebuah peta berskala 1 : ${sc.toLocaleString('en-US').replace(/,/g, ' ')}. Jarak di peta ialah ${cm} cm. Berapakah jarak sebenar dalam kilometer?`, unit: 'km' },
      answer: { value: km, tolerance: 0.01 },
      hint: '1 cm di peta = (nombor skala) cm di bumi. 100 000 cm = 1 km.',
      explanation: `${cm} cm × ${sc} = ${cm * sc} cm.\n${cm * sc} cm ÷ 100 000 = ${km} km.` });
  }
  for (let i = 0; i < 8; i++) {
    const sc = [25000, 50000, 100000][Math.floor(r() * 3)]; const km = [1, 2, 2.5, 3, 4, 5][Math.floor(r() * 6)];
    const cm = Number(((km * 100000) / sc).toFixed(2));
    out.push({ id: `sk-inv-${i}`, sub: '1.1', concept: 'gg.f2.1.scale_inverse', type: 'numeric', difficulty: 4,
      pool: i % 2 ? 'assessment' : 'practice', marks: 2,
      prompt: { text: `Jarak sebenar antara dua bandar ialah ${km} km. Pada peta berskala 1 : ${sc.toLocaleString('en-US').replace(/,/g, ' ')}, berapakah jarak di peta dalam cm?`, unit: 'cm' },
      answer: { value: cm, tolerance: 0.01 },
      hint: 'Tukar km kepada cm dahulu (× 100 000), kemudian bahagi dengan nombor skala.',
      explanation: `${km} km = ${km * 100000} cm.\n${km * 100000} ÷ ${sc} = ${cm} cm.` });
  }
  return out;
}

const fixed: QuestionDef[] = [
  { id: 'sk-1', sub: '1.1', concept: 'gg.f2.1.scale_def', type: 'mcq', difficulty: 1, pool: 'practice',
    prompt: { text: 'Skala peta ialah…', options: ['nisbah antara jarak di peta dengan jarak sebenar di permukaan bumi', 'arah utara pada peta', 'warna yang digunakan pada peta', 'tajuk sesebuah peta'] },
    answer: { correct: 0 }, explanation: 'Skala menunjukkan hubungan jarak di peta dengan jarak sebenar.' },
  { id: 'sk-2', sub: '1.1', concept: 'gg.f2.1.scale_types', type: 'match', difficulty: 2, pool: 'practice',
    prompt: { text: 'Padankan jenis skala dengan contohnya.', left: ['Skala pecahan wakilan', 'Skala penyataan', 'Skala lurus'], right: ['1 : 50 000', '1 cm mewakili 0.5 km', 'Garis berbahagi bertanda 0, 1, 2 km'] },
    answer: { pairs: { '0': '0', '1': '1', '2': '2' } },
    explanation: 'Pecahan wakilan = nisbah; penyataan = ayat; lurus = garis berbahagi.' },
  { id: 'sk-3', sub: '1.1', concept: 'gg.f2.1.scale_types', type: 'mcq', difficulty: 2, pool: 'assessment',
    prompt: { text: '"1 cm mewakili 2 km" ialah contoh skala…', options: ['penyataan', 'pecahan wakilan', 'lurus', 'kontur'] },
    answer: { correct: 0 }, explanation: 'Skala yang ditulis dalam bentuk ayat dipanggil skala penyataan.' },
  { id: 'sk-4', sub: '1.1', concept: 'gg.f2.1.scale_convert', type: 'mcq', difficulty: 3, pool: 'practice',
    prompt: { text: 'Skala 1 : 50 000 sama dengan…', options: ['1 cm mewakili 0.5 km', '1 cm mewakili 5 km', '1 cm mewakili 50 km', '1 cm mewakili 0.05 km'] },
    answer: { correct: 0 }, hint: '50 000 cm ÷ 100 000 = ? km', explanation: '50 000 cm = 0.5 km, jadi 1 cm mewakili 0.5 km.' },
  { id: 'sk-5', sub: '1.1', concept: 'gg.f2.1.scale_convert', type: 'mcq', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Skala 1 : 200 000 sama dengan…', options: ['1 cm mewakili 2 km', '1 cm mewakili 20 km', '1 cm mewakili 0.2 km', '1 cm mewakili 200 km'] },
    answer: { correct: 0 }, explanation: '200 000 cm ÷ 100 000 = 2 km.' },
  { id: 'sk-6', sub: '1.1', concept: 'gg.f2.1.scale_compare', type: 'mcq', difficulty: 4, pool: 'assessment', marks: 2,
    prompt: { text: 'Peta manakah menunjukkan butiran (perincian) yang paling banyak?', options: ['1 : 10 000', '1 : 50 000', '1 : 250 000', '1 : 1 000 000'] },
    answer: { correct: 0 }, explanation: 'Skala besar (nombor penyebut kecil) seperti 1 : 10 000 menunjukkan kawasan kecil dengan lebih terperinci.' },
  { id: 'sk-7', sub: '1.1', concept: 'gg.f2.1.scale_compare', type: 'tf', difficulty: 4, pool: 'practice',
    prompt: { text: 'Benar atau palsu: peta berskala 1 : 1 000 000 sesuai untuk menunjukkan seluruh negara.' }, answer: { correct: true },
    explanation: 'Skala kecil meliputi kawasan luas seperti negara, tetapi kurang terperinci.' },
  { id: 'jr-1', sub: '1.2', concept: 'gg.f2.1.distance_straight', type: 'mcq', difficulty: 1, pool: 'practice',
    prompt: { text: 'Alat yang paling sesuai untuk mengukur jarak lurus di peta ialah…', options: ['pembaris', 'jangka sudut', 'termometer', 'kompas'] },
    answer: { correct: 0 }, explanation: 'Jarak lurus diukur terus dengan pembaris.' },
  { id: 'jr-2', sub: '1.2', concept: 'gg.f2.1.distance_curved', type: 'mcq', difficulty: 2, pool: 'practice',
    prompt: { text: 'Bagaimanakah cara mengukur jarak jalan raya yang bengkang-bengkok di peta?', options: ['Gunakan benang atau jalur kertas mengikut liku jalan, kemudian ukur dengan pembaris', 'Ukur garis lurus dari hujung ke hujung', 'Kira bilangan petak grid', 'Gunakan kompas'] },
    answer: { correct: 0 }, explanation: 'Benang/jalur kertas mengikut setiap selekoh, kemudian panjangnya diukur dan ditukar menggunakan skala.' },
  { id: 'jr-3', sub: '1.2', concept: 'gg.f2.1.distance_curved', type: 'order', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Susun langkah mengukur jarak tidak lurus di peta.', items: ['Letakkan benang mengikut liku jalan', 'Tandakan titik akhir pada benang', 'Luruskan benang dan ukur dengan pembaris', 'Tukar ukuran kepada jarak sebenar menggunakan skala'] },
    answer: { order: ['Letakkan benang mengikut liku jalan', 'Tandakan titik akhir pada benang', 'Luruskan benang dan ukur dengan pembaris', 'Tukar ukuran kepada jarak sebenar menggunakan skala'] },
    explanation: 'Ikut liku → tanda → ukur → tukar dengan skala.' },
  { id: 'jr-4', sub: '1.2', concept: 'gg.f2.1.distance_straight', type: 'tf', difficulty: 2, pool: 'assessment',
    prompt: { text: 'Benar atau palsu: jarak sebenar jalan yang berliku selalunya lebih panjang daripada jarak lurus antara dua tempat yang sama.' }, answer: { correct: true },
    explanation: 'Garis lurus ialah jarak terpendek antara dua titik.' },
  { id: 'jr-5', sub: '1.2', concept: 'gg.f2.1.distance_straight', type: 'mcq', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Jarak lurus antara dua tempat dipanggil juga…', options: ['jarak sesat burung terbang', 'jarak jalan raya', 'jarak kontur', 'jarak bearing'] },
    answer: { correct: 0 }, explanation: 'Jarak lurus = jarak "burung terbang", tanpa mengikut jalan.' },
];

const ch1: ChapterDef = {
  number: 1, title_ms: 'Skala dan Jarak', title_en: 'Scale and Distance', theme: 'Kemahiran Geografi',
  verification: 'source_corroborated', source_note: 'Chapter title corroborated by multiple textbook listings. Subchapter titles need textbook check.',
  intro: {
    why: 'Peta membantu kita merancang perjalanan, mencari lokasi dan memahami kawasan. Tanpa skala, kita tidak tahu sejauh mana sesuatu tempat sebenarnya.',
    overview: 'Anda akan belajar jenis-jenis skala, menukar skala, dan mengukur jarak lurus serta jarak tidak lurus di peta.',
    objectives: ['Menyatakan maksud skala', 'Mengenal pasti jenis-jenis skala', 'Menukar skala dari satu bentuk ke bentuk lain', 'Mengukur dan mengira jarak lurus dan jarak tidak lurus'],
    keyConcepts: ['Skala pecahan wakilan', 'Skala penyataan', 'Skala lurus', 'Jarak lurus', 'Jarak tidak lurus'],
    alt: 'Maps help us plan journeys. This chapter covers types of scale and measuring distances.',
  },
  recap: {
    summary: ['Skala = nisbah jarak di peta kepada jarak sebenar.', 'Tiga jenis: pecahan wakilan, penyataan, lurus.', 'Jarak lurus: pembaris. Jarak tidak lurus: benang/jalur kertas.'],
    facts: ['1 km = 100 000 cm', '1 : 50 000 → 1 cm mewakili 0.5 km', 'Skala besar = lebih terperinci, kawasan kecil'],
    formulas: ['Jarak sebenar = jarak di peta × penyebut skala', 'km = cm ÷ 100 000'],
    memory: ['"Lima kosong, buang lima" → bahagi 100 000 untuk dapat km', 'Penyebut KECIL = skala BESAR = butiran BANYAK'],
    mindmap: { kind: 'tree', root: 'Skala dan Jarak', children: [
      { label: 'Skala', children: ['Pecahan wakilan', 'Penyataan', 'Lurus', 'Penukaran'] },
      { label: 'Jarak', children: ['Lurus (pembaris)', 'Tidak lurus (benang)', 'Kira jarak sebenar'] }] },
  },
  glossary: [
    { term: 'Skala', meaning: 'Nisbah antara jarak di peta dengan jarak sebenar.', meaning_alt: 'Scale' },
    { term: 'Pecahan wakilan', meaning: 'Skala dalam bentuk nisbah seperti 1 : 50 000.', meaning_alt: 'Representative fraction' },
  ],
  subchapters: [
    { number: '1.1', title_ms: 'Skala', title_en: 'Scale', verification: 'needs_review', lang: 'ms', lesson: [
      { type: 'concept', title: 'Apakah skala?', body: '**Skala** ialah **nisbah antara jarak di peta dengan jarak sebenar** di permukaan bumi.', alt: 'Scale is the ratio of map distance to real distance.', visual: { kind: 'scale', ratio: 50000, mapCm: 4, caption: '4 cm di peta = 2 km sebenar' } },
      { type: 'concept', title: 'Tiga jenis skala', body: 'Skala boleh ditulis dalam tiga bentuk:', visual: { kind: 'table', head: ['Jenis', 'Contoh'], rows: [['Pecahan wakilan', '1 : 50 000'], ['Penyataan', '1 cm mewakili 0.5 km'], ['Lurus', 'Garis berbahagi 0 — 1 — 2 km']] } },
      { type: 'example', title: 'Menukar skala', problem: 'Tukar 1 : 50 000 kepada skala penyataan.', steps: ['1 cm di peta = 50 000 cm sebenar', '50 000 cm ÷ 100 000 = 0.5 km'], answer: '1 cm mewakili 0.5 km' },
      { type: 'example', title: 'Mengira jarak sebenar', problem: 'Peta 1 : 25 000. Jarak di peta 6 cm. Jarak sebenar?', steps: ['6 × 25 000 = 150 000 cm', '150 000 ÷ 100 000 = 1.5 km'], answer: '1.5 km' },
      { type: 'check', qid: 'f2-gg-01-q-sk-1' },
      { type: 'check', qid: 'f2-gg-01-q-sk-calc-0' },
      { type: 'concept', title: 'Skala besar vs skala kecil', body: '**Skala besar** (contoh 1 : 10 000) → kawasan kecil, **butiran banyak**. **Skala kecil** (contoh 1 : 1 000 000) → kawasan luas, butiran sedikit.' },
      { type: 'memory', title: 'Helah', body: 'Untuk tukar cm ke km, **buang lima sifar** (bahagi 100 000).' },
    ] },
    { number: '1.2', title_ms: 'Mengukur Jarak', title_en: 'Measuring Distance', verification: 'needs_review', lang: 'ms', lesson: [
      { type: 'concept', title: 'Jarak lurus', body: '**Jarak lurus** ialah jarak terpendek antara dua tempat ("burung terbang"). Ukur terus menggunakan **pembaris**.' },
      { type: 'concept', title: 'Jarak tidak lurus', body: 'Jalan raya, sungai dan landasan kereta api **berliku**. Gunakan **benang** atau **jalur kertas** untuk mengikut setiap selekoh.', visual: { kind: 'flow', steps: ['Ikut liku dengan benang', 'Tanda titik akhir', 'Ukur dengan pembaris', 'Darab dengan skala'] } },
      { type: 'realworld', title: 'Merancang perjalanan', body: 'Aplikasi navigasi telefon mengira jarak jalan raya (tidak lurus), bukan jarak lurus — sebab itu jarak jalan biasanya lebih jauh.' },
      { type: 'check', qid: 'f2-gg-01-q-jr-2' },
    ] },
  ],
  questions: [...fixed, ...genScale()],
};

const p = 'Chapter title corroborated by multiple listings; subchapters awaiting verification.';
const rest: ChapterDef[] = [
  { number: 2, title_ms: 'Peta Topografi', title_en: 'Topographic Maps', theme: 'Kemahiran Geografi', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 3, title_ms: 'Pergerakan Bumi dan Kesannya terhadap Cuaca dan Iklim', title_en: 'Earth\'s Movements and Their Effects on Weather and Climate', theme: 'Geografi Fizikal', verification: 'needs_review', source_note: 'Title paraphrased from a search summary; exact wording needs textbook check.', subchapters: [] },
  { number: 4, title_ms: 'Cuaca dan Iklim di Malaysia', title_en: 'Weather and Climate in Malaysia', theme: 'Geografi Fizikal', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 5, title_ms: 'Pengangkutan di Malaysia', title_en: 'Transportation in Malaysia', theme: 'Geografi Manusia', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 6, title_ms: 'Telekomunikasi di Malaysia', title_en: 'Telecommunication in Malaysia', theme: 'Geografi Manusia', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 7, title_ms: 'Kepelbagaian Iklim dan Pengaruhnya terhadap Kegiatan Manusia di Asia', title_en: 'Climate Diversity and Its Influence on Human Activities in Asia', theme: 'Geografi Kawasan', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 8, title_ms: 'Jenis dan Kemajuan Pengangkutan di Asia', title_en: 'Types and Development of Transportation in Asia', theme: 'Geografi Kawasan', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 9, title_ms: 'Pemanasan Global', title_en: 'Global Warming', theme: 'Isu dan Pengurusan Alam Sekitar', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 10, title_ms: 'Teknologi Hijau', title_en: 'Green Technology', theme: 'Isu dan Pengurusan Alam Sekitar', verification: 'source_corroborated', source_note: p, subchapters: [] },
  { number: 11, title_ms: 'Panduan Kerja Lapangan', title_en: 'Fieldwork Guide', theme: 'Kerja Lapangan', verification: 'source_corroborated', source_note: p, subchapters: [] },
];

export const geografi: SubjectDef = {
  code: 'gg', name_en: 'Geography', name_ms: 'Geografi', color: '#38BDF8', icon: 'globe',
  instruction_langs: ['ms'], structure_basis: 'KSSM textbook chapters (11)',
  refs: [
    { kind: 'dskp', title: 'DSKP KSSM Geografi Tingkatan 2 (KPM)' },
    { kind: 'textbook', title: 'Buku Teks Geografi Tingkatan 2 KSSM (KPM)', note: '11 chapters across Kemahiran Geografi, Geografi Fizikal, Geografi Manusia, Geografi Kawasan, Isu Alam Sekitar, Kerja Lapangan.' },
  ],
  chapters: [ch1, ...rest],
};
