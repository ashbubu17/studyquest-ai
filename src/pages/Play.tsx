import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { GAMES } from '@/games/games';
import { Character } from '@/characters/Character';
import { PageHeader } from '@/components/ui';

export default function Play() {
  const { student } = useAuth();
  const [best, setBest] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!student) return;
    void supabase.from('game_scores').select('game_id, score').eq('student_id', student.id).then(({ data }) => {
      const b: Record<string, number> = {};
      for (const r of (data ?? []) as { game_id: string; score: number }[]) b[r.game_id] = Math.max(b[r.game_id] ?? 0, r.score);
      setBest(b);
    });
  }, [student]);
  return (
    <div className="p-4">
      <PageHeader title="🎮 Play & Learn" subtitle="Every game practises a real chapter" back={false} />
      <div className="grid gap-3">
        {GAMES.map((g, i) => (
          <motion.div key={g.id} initial={{ y: 12, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ delay: i * 0.05 }}>
            <Link to={`/play/${g.id}`} className="card flex items-center gap-3 overflow-hidden p-3">
              <div className="-my-3 -ml-2"><Character id={g.host} pose="idle" size={74} /></div>
              <div className="min-w-0 flex-1">
                <p className="font-black">{g.icon} {g.name}</p>
                <p className="truncate text-xs font-bold text-brand">{g.chapter}</p>
                <p className="line-clamp-2 text-xs text-slate-500">{g.desc}</p>
              </div>
              {best[g.id] !== undefined && <span className="chip">Best {best[g.id]}</span>}
            </Link>
          </motion.div>))}
      </div>
      <p className="mt-4 text-center text-xs text-slate-500">Game XP is capped daily so learning stays the main way to level up.</p>
    </div>
  );
}
