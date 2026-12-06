import type { SubjectDef, QuestionDef, ChapterDef } from '../types.ts';

// Simpulan bahasa & peribahasa: well-established meanings (Kamus Dewan usage).
export const SIMPULAN: [string, string][] = [
  ['buah tangan', 'hadiah atau oleh-oleh'], ['ringan tulang', 'rajin bekerja'], ['berat tulang', 'malas bekerja'],
  ['panjang tangan', 'suka mencuri'], ['kaki bangku', 'tidak pandai bermain bola'], ['mulut murai', 'suka bercakap / kecoh'],
  ['cakar ayam', 'tulisan yang buruk'], ['hidung tinggi', 'sombong'], ['anak emas', 'orang yang paling disayangi'],
  ['lintah darat', 'orang yang meminjamkan wang dengan bunga yang tinggi'], ['makan suap', 'menerima rasuah'], ['cahaya mata', 'anak'],
  ['otak udang', 'bodoh'], ['buah hati', 'kekasih / orang yang disayangi'],
];
export const PERIBAHASA: [string, string][] = [
  ['Bagai aur dengan tebing', 'hidup saling tolong-menolong'],
  ['Seperti katak di bawah tempurung', 'orang yang pengetahuannya sempit / tidak tahu dunia luar'],
  ['Seperti kacang lupakan kulit', 'orang yang lupa asal usul atau tidak mengenang budi'],
  ['Melentur buluh biarlah dari rebungnya', 'mendidik anak biarlah sejak kecil'],
  ['Sedikit-sedikit, lama-lama jadi bukit', 'usaha atau simpanan yang sedikit lama-kelamaan menjadi banyak'],
  ['Di mana bumi dipijak, di situ langit dijunjung', 'menghormati adat resam tempat yang didiami'],
  ['Berat sama dipikul, ringan sama dijinjing', 'bekerjasama dalam susah dan senang'],
  ['Bulat air kerana pembetung, bulat manusia kerana muafakat', 'kesepakatan dicapai melalui perbincangan / muafakat'],
  ['Alah bisa tegal biasa', 'sesuatu yang sukar menjadi mudah apabila sudah biasa'],
  ['Bagai menatang minyak yang penuh', 'menjaga dengan penuh kasih sayang'],
];

function shuffle<T>(xs: T[], seed: number): T[] { const a = [...xs]; let s = seed; for (let i = a.length - 1; i > 0; i--) { s = (s * 9301 + 49297) % 233280; const j = Math.floor((s / 233280) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function genMeaning(list: [string, string][], sub: string, concept: string, prefix: string, label: string): QuestionDef[] {
  return list.map(([phrase, meaning], i) => {
    const wrong = shuffle(list.filter((_, j) => j !== i).map((x) => x[1]), i + 3).slice(0, 3);
    const options = shuffle([meaning, ...wrong], i + 11);
    return { id: `${prefix}-${i}`, sub, concept: `${concept}.${i % 4}`, type: 'mcq' as const, difficulty: (i < 5 ? 2 : 3) as 2 | 3,
      pool: (i % 2 ? 'assessment' : 'practice') as 'practice' | 'assessment',
      prompt: { text: `Apakah maksud ${label} "${phrase}"?`, options }, answer: { correct: options.indexOf(meaning) },
      hint: 'Fikirkan gambaran yang digunakan dalam ungkapan itu.',
      explanation: `"${phrase}" bermaksud ${meaning}.` };
  });
}

const fixed: QuestionDef[] = [
  { id: 'sb-def', sub: '1.1', concept: 'bm.f2.1.simpulan_def', type: 'mcq', difficulty: 1, pool: 'practice',
    prompt: { text: 'Simpulan bahasa ialah…', options: ['ungkapan yang terdiri daripada dua atau tiga perkataan dengan maksud tertentu', 'ayat yang sangat panjang', 'puisi empat baris', 'perkataan pinjaman bahasa Inggeris'] },
    answer: { correct: 0 }, explanation: 'Simpulan bahasa ialah ungkapan ringkas (biasanya dua atau tiga perkataan) yang membawa maksud kiasan.' },
  { id: 'sb-ctx-1', sub: '1.1', concept: 'bm.f2.1.simpulan_ayat', type: 'mcq', difficulty: 3, pool: 'practice',
    prompt: { text: 'Pilih simpulan bahasa yang sesuai: Aiman sangat ___; dia selalu membantu ibu mengemas rumah tanpa disuruh.', options: ['ringan tulang', 'berat tulang', 'panjang tangan', 'kaki bangku'] },
    answer: { correct: 0 }, explanation: 'Membantu tanpa disuruh = rajin → ringan tulang.' },
  { id: 'sb-ctx-2', sub: '1.1', concept: 'bm.f2.1.simpulan_ayat', type: 'mcq', difficulty: 3, pool: 'assessment',
    prompt: { text: 'Pilih simpulan bahasa yang sesuai: Tulisan Danial seperti ___ sehingga guru sukar membacanya.', options: ['cakar ayam', 'buah tangan', 'anak emas', 'cahaya mata'] },
    answer: { correct: 0 }, explanation: 'Tulisan buruk = cakar ayam.' },
  { id: 'sb-ctx-3', sub: '1.1', concept: 'bm.f2.1.simpulan_ayat', type: 'fill', difficulty: 4, pool: 'assessment',
    prompt: { text: 'Lengkapkan dengan simpulan bahasa: Nenek membawa kuih bahulu sebagai ___ ketika melawat kami.' },
    answer: { accept: ['buah tangan'] }, explanation: 'Hadiah semasa melawat = buah tangan.' },
  { id: 'pb-def', sub: '1.2', concept: 'bm.f2.1.peribahasa_jenis', type: 'match', difficulty: 2, pool: 'practice',
    prompt: { text: 'Padankan jenis peribahasa dengan contohnya.', left: ['Perumpamaan', 'Pepatah', 'Simpulan bahasa'], right: ['Bagai aur dengan tebing', 'Melentur buluh biarlah dari rebungnya', 'Ringan tulang'] },
    answer: { pairs: { '0': '0', '1': '1', '2': '2' } },
    explanation: 'Perumpamaan menggunakan perkataan bagai/seperti; pepatah ialah ungkapan nasihat; simpulan bahasa ialah ungkapan ringkas.' },
  { id: 'pb-ctx-1', sub: '1.2', concept: 'bm.f2.1.peribahasa_situasi', type: 'mcq', difficulty: 4, pool: 'practice',
    prompt: { text: 'Penduduk kampung bergotong-royong membina semula rumah Pak Ali yang terbakar. Peribahasa yang paling sesuai ialah…', options: ['Berat sama dipikul, ringan sama dijinjing', 'Seperti katak di bawah tempurung', 'Seperti kacang lupakan kulit', 'Alah bisa tegal biasa'] },
    answer: { correct: 0 }, explanation: 'Bersama-sama membantu dalam kesusahan → berat sama dipikul, ringan sama dijinjing.' },
  { id: 'pb-ctx-2', sub: '1.2', concept: 'bm.f2.1.peribahasa_situasi', type: 'mcq', difficulty: 4, pool: 'assessment', marks: 2,
    prompt: { text: 'Mei Ling menyimpan RM1 setiap hari. Selepas setahun, simpanannya lebih RM300. Peribahasa yang sesuai ialah…', options: ['Sedikit-sedikit, lama-lama jadi bukit', 'Bagai menatang minyak yang penuh', 'Di mana bumi dipijak, di situ langit dijunjung', 'Seperti katak di bawah tempurung'] },
    answer: { correct: 0 }, explanation: 'Simpanan sedikit demi sedikit menjadi banyak.' },
  { id: 'pb-ctx-3', sub: '1.2', concept: 'bm.f2.1.peribahasa_situasi', type: 'mcq', difficulty: 4, pool: 'assessment', marks: 2,
    prompt: { text: 'Semasa melawat Sabah, Kumar mengikut adat tempatan dan menghormati budaya penduduk di situ. Peribahasa yang sesuai ialah…', options: ['Di mana bumi dipijak, di situ langit dijunjung', 'Seperti kacang lupakan kulit', 'Alah bisa tegal biasa', 'Bagai aur dengan tebing'] },
    answer: { correct: 0 }, explanation: 'Menghormati adat tempat yang didiami.' },
  { id: 'pb-tf', sub: '1.2', concept: 'bm.f2.1.peribahasa_jenis', type: 'tf', difficulty: 2, pool: 'assessment',
    prompt: { text: 'Benar atau palsu: perumpamaan biasanya menggunakan perkataan "bagai", "seperti" atau "laksana".' }, answer: { correct: true },
    explanation: 'Perumpamaan membuat perbandingan menggunakan kata bagai, seperti, umpama, laksana.' },
];

const seniBahasa: ChapterDef = {
  number: 1, title_ms: 'Seni Bahasa: Simpulan Bahasa dan Peribahasa', title_en: 'Language Arts: Idioms and Proverbs', theme: 'Aspek Seni Bahasa / Peribahasa',
  verification: 'needs_review',
  source_note: 'StudyQuest module organised by DSKP aspect (peribahasa within Aspek Seni Bahasa/Tatabahasa). Not mapped to a specific textbook unit yet; Form 2 peribahasa list to be checked against the textbook appendix.',
  intro: {
    why: 'Peribahasa menjadikan karangan dan pertuturan lebih indah dan bermakna. Dalam peperiksaan, penggunaan peribahasa yang tepat boleh menambah markah.',
    overview: 'Anda akan memahami simpulan bahasa, perumpamaan dan pepatah, serta menggunakannya dalam ayat dan situasi yang betul.',
    objectives: ['Memahami maksud simpulan bahasa', 'Membezakan jenis peribahasa', 'Menggunakan peribahasa mengikut situasi'],
    keyConcepts: ['Simpulan bahasa', 'Perumpamaan', 'Pepatah', 'Maksud kiasan'],
    alt: 'Idioms and proverbs make writing richer and can earn extra marks.',
  },
  recap: {
    summary: ['Simpulan bahasa: ungkapan ringkas 2–3 perkataan (ringan tulang).', 'Perumpamaan: perbandingan dengan bagai/seperti (bagai aur dengan tebing).', 'Pepatah: ungkapan nasihat (melentur buluh biarlah dari rebungnya).'],
    facts: ['Gunakan peribahasa yang sesuai dengan situasi, bukan sekadar menghafal.', 'Tulis maksud dalam ayat sendiri semasa latihan.'],
    memory: ['Bagai/Seperti → Perumpamaan', 'Dua perkataan → Simpulan bahasa', 'Nasihat → Pepatah'],
    mindmap: { kind: 'tree', root: 'Peribahasa', children: [
      { label: 'Simpulan bahasa', children: ['ringan tulang', 'buah tangan', 'cakar ayam'] },
      { label: 'Perumpamaan', children: ['Bagai aur dengan tebing', 'Seperti katak di bawah tempurung'] },
      { label: 'Pepatah', children: ['Melentur buluh…', 'Sedikit-sedikit…'] }] },
  },
  glossary: [{ term: 'Maksud kiasan', meaning: 'Maksud tersirat yang berbeza daripada maksud harfiah perkataan.', meaning_alt: 'Figurative meaning' }],
  subchapters: [
    { number: '1.1', title_ms: 'Simpulan Bahasa', title_en: 'Idioms (Simpulan Bahasa)', lang: 'ms', lesson: [
      { type: 'concept', title: 'Apakah simpulan bahasa?', body: '**Simpulan bahasa** ialah **ungkapan ringkas** (biasanya dua atau tiga perkataan) yang mempunyai **maksud kiasan**.', alt: 'An idiom is a short fixed phrase with a figurative meaning.', visual: { kind: 'boxes', terms: ['ringan tulang', 'buah tangan', 'mulut murai'] } },
      { type: 'term', term: 'ringan tulang', meaning: 'rajin bekerja', alt: 'hardworking' },
      { type: 'term', term: 'panjang tangan', meaning: 'suka mencuri', alt: 'likes to steal' },
      { type: 'example', title: 'Dalam ayat', problem: 'Bina ayat dengan "kaki bangku".', steps: ['Maksud: tidak pandai bermain bola', 'Pastikan konteks ayat menunjukkan maksud itu'], answer: 'Walaupun Hafiz kaki bangku, dia tetap bersemangat menyertai latihan bola sepak.' },
      { type: 'check', qid: 'f2-bm-01-q-sb-def' },
      { type: 'check', qid: 'f2-bm-01-q-sb-ctx-1' },
      { type: 'memory', title: 'Helah', body: 'Bayangkan gambarnya: **ringan tulang** — tulang ringan, mudah bergerak, jadi **rajin**!' },
    ] },
    { number: '1.2', title_ms: 'Perumpamaan dan Pepatah', title_en: 'Similes and Proverbs', lang: 'ms', lesson: [
      { type: 'concept', title: 'Perumpamaan', body: '**Perumpamaan** membandingkan sesuatu menggunakan perkataan **bagai, seperti, umpama, laksana**.\nContoh: **Bagai aur dengan tebing** — hidup saling tolong-menolong.' },
      { type: 'concept', title: 'Pepatah', body: '**Pepatah** ialah ungkapan yang mengandungi **nasihat atau pengajaran**.\nContoh: **Melentur buluh biarlah dari rebungnya** — mendidik biarlah sejak kecil.' },
      { type: 'realworld', title: 'Dalam karangan', body: 'Karangan tentang **perpaduan**? Gunakan "**Bulat air kerana pembetung, bulat manusia kerana muafakat**". Tentang **menabung**? "**Sedikit-sedikit, lama-lama jadi bukit**".' },
      { type: 'check', qid: 'f2-bm-01-q-pb-def' },
      { type: 'check', qid: 'f2-bm-01-q-pb-ctx-1' },
      { type: 'memory', title: 'Ingat', body: '**Bagai/Seperti → Perumpamaan. Nasihat → Pepatah.**' },
    ] },
  ],
  questions: [...fixed, ...genMeaning(SIMPULAN, '1.1', 'bm.f2.1.simpulan_maksud', 'sbm', 'simpulan bahasa'), ...genMeaning(PERIBAHASA, '1.2', 'bm.f2.1.peribahasa_maksud', 'pbm', 'peribahasa')],
};

const coming = (n: number, ms: string, en: string, note: string): ChapterDef =>
  ({ number: n, title_ms: ms, title_en: en, verification: 'needs_review', source_note: note, subchapters: [] });

export const bm: SubjectDef = {
  code: 'bm', name_en: 'Malay Language', name_ms: 'Bahasa Melayu', color: '#EF4444', icon: 'pen',
  instruction_langs: ['ms'], structure_basis: 'DSKP aspect modules (not textbook units)',
  refs: [
    { kind: 'dskp', title: 'DSKP KSSM Bahasa Melayu Tingkatan 2 (BPK, KPM, 2016)', note: 'Standards: Kemahiran Mendengar dan Bertutur, Membaca, Menulis, Aspek Seni Bahasa, Aspek Tatabahasa.' },
    { kind: 'textbook', title: 'Buku Teks Bahasa Melayu Tingkatan 2 KSSM (KPM)', note: 'Textbook unit list not yet verified.' },
  ],
  chapters: [
    seniBahasa,
    coming(2, 'Tatabahasa: Golongan Kata', 'Grammar: Word Classes', 'Planned module (Aspek Tatabahasa). Content not yet written.'),
    coming(3, 'Tatabahasa: Ayat dan Imbuhan', 'Grammar: Sentences and Affixes', 'Planned module (Aspek Tatabahasa). Content not yet written.'),
    coming(4, 'Pemahaman', 'Comprehension', 'Planned module (Kemahiran Membaca). Content not yet written.'),
    coming(5, 'Penulisan dan Karangan', 'Writing and Essays', 'Planned module (Kemahiran Menulis). Content not yet written.'),
  ],
};
