import { useAuth } from './auth';

const D = {
  home: ['Home', 'Utama'], learn: ['Learn', 'Belajar'], play: ['Play', 'Main'], challenge: ['Challenge', 'Cabaran'], profile: ['Profile', 'Profil'],
  welcomeBack: ['Welcome back', 'Selamat kembali'], ready: ['Ready for another learning adventure?', 'Bersedia untuk pengembaraan ilmu seterusnya?'],
  todaysMissions: ["Today's missions", 'Misi hari ini'], continueLearning: ['Continue learning', 'Sambung belajar'],
  streak: ['Day streak', 'Hari berturut'], xp: ['XP', 'XP'], level: ['Level', 'Tahap'], weakTopics: ['Topics to strengthen', 'Topik perlu diperkukuh'],
  revisionDue: ['Revision due', 'Ulang kaji hari ini'], subjects: ['Subjects', 'Subjek'], start: ['Start', 'Mula'], next: ['Next', 'Seterusnya'],
  back: ['Back', 'Kembali'], check: ['Check', 'Semak'], idk: ["I Don't Know", 'Saya Tidak Tahu'], tryAgain: ['Try again', 'Cuba lagi'],
  correct: ['Correct!', 'Betul!'], notQuite: ['Not quite', 'Belum tepat'], practice: ['Practice', 'Latihan'], test: ['Test', 'Ujian'],
  lessons: ['Lessons', 'Pelajaran'], recap: ['Recap', 'Rumusan'], review: ['Review', 'Semakan'], comingSoon: ['Coming soon', 'Akan datang'],
  offline: ['Offline', 'Luar talian'], settings: ['Settings', 'Tetapan'], logout: ['Log out', 'Log keluar'], leaderboard: ['Leaderboard', 'Papan pendahulu'],
  friends: ['Friends', 'Rakan'], achievements: ['Achievements', 'Pencapaian'], analytics: ['Progress', 'Kemajuan'], plan: ['30-Day Plan', 'Pelan 30 Hari'],
  revision: ['Smart Revision', 'Ulang Kaji Pintar'], notebook: ['Notebook', 'Buku Nota'], search: ['Search', 'Cari'], minutes: ['min', 'min'],
} as const;
export type I18nKey = keyof typeof D;

export function useT() {
  const { student } = useAuth();
  const lang = student?.language ?? 'en';
  return { lang, t: (k: I18nKey) => D[k][lang === 'ms' ? 1 : 0] };
}
