import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Character, type Pose } from '@/characters/Character';
import { CHARACTER_IDS, CHARACTERS } from '@/characters/registry';

export function Logo({ size = 'text-3xl' }: { size?: string }) {
  return (
    <div className={`font-black tracking-tight ${size}`}>
      <span className="bg-gradient-to-r from-brand via-bubble to-sky bg-clip-text text-transparent">StudyQuest</span>
      <span className="ml-1 rounded-xl bg-sun px-2 text-ink">AI</span>
    </div>
  );
}

const PARADE: Pose[] = ['wave', 'dance', 'jump', 'fly', 'celebrate', 'talk'];

export function Welcome() {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden px-6 pb-10 pt-[max(env(safe-area-inset-top),2rem)]">
      {[...'📐🧪🌏📜✏️🔤'].map((e, i) => (
        <motion.span key={i} className="absolute text-3xl opacity-40" style={{ left: `${(i * 17 + 5) % 90}%`, top: `${(i * 23 + 8) % 60}%` }}
          animate={{ y: [0, -14, 0], rotate: [0, 10, 0] }} transition={{ repeat: Infinity, duration: 3 + i * 0.4 }}>{e}</motion.span>
      ))}
      <motion.div initial={{ y: -20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="relative text-center">
        <Logo size="text-4xl" />
        <p className="mt-1 text-sm font-black uppercase tracking-[0.25em] text-brand">Learn · Play · Compete · Level Up</p>
      </motion.div>

      <div className="relative mt-6 grid grid-cols-3 place-items-end gap-y-2">
        {CHARACTER_IDS.map((id, i) => (
          <motion.div key={id} initial={{ y: 60, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: 0.15 * i, type: 'spring' }} className="grid place-items-center">
            <Character id={id} pose={PARADE[i]} size={88} title={CHARACTERS[id].name} />
            <span className="text-center text-[10px] font-black leading-tight text-slate-500">{CHARACTERS[id].name}</span>
          </motion.div>
        ))}
      </div>

      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }} className="relative mt-6 text-center">
        <h1 className="text-2xl font-black">Your next learning adventure starts here!</h1>
        <ul className="mx-auto mt-3 grid max-w-xs gap-1 text-left text-sm font-bold text-slate-600 dark:text-slate-300">
          <li>📚 Step-by-step lessons for the Malaysian syllabus (starting with Form 2)</li>
          <li>🧠 Practice that adapts — and helps when you say "I don't know"</li>
          <li>⚔️ Real-time quiz battles and family leaderboards</li>
          <li>🎮 Mini-games that teach, hosted by six silly companions</li>
        </ul>
      </motion.div>

      <div className="relative mt-auto grid gap-3 pt-8">
        <Link to="/register" className="btn-primary py-4 text-lg">Create account</Link>
        <Link to="/login" className="btn-secondary py-4 text-lg">Log in</Link>
      </div>
    </div>
  );
}
