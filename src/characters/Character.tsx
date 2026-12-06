// Original SVG interpretations of the six StudyQuest companions on a shared animation rig.
// Each character has its own body/head art; limbs, face and poses are animated with framer-motion.
import { motion, type TargetAndTransition, type Transition } from 'framer-motion';
import { memo, type ReactNode } from 'react';
import type { CharacterId } from '@/lib/types';

export type Pose = 'idle' | 'walk' | 'run' | 'jump' | 'dance' | 'wave' | 'think' | 'confused' | 'celebrate' | 'sleep'
  | 'talk' | 'surprised' | 'sad' | 'encourage' | 'sit' | 'fly';
type Expr = 'happy' | 'neutral' | 'surprised' | 'sad' | 'sleepy' | 'thinking' | 'talk' | 'smirk' | 'stern';

interface PoseDef { body?: TargetAndTransition; legL?: number[]; legR?: number[]; armL?: number[]; armR?: number[]; head?: number[]; dur: number; expr: Expr; zzz?: boolean; sparkle?: boolean; question?: boolean }

const POSES: Record<Pose, PoseDef> = {
  idle:      { body: { y: [0, -2, 0] }, armL: [8, 12, 8], armR: [-8, -12, -8], head: [0, 2, 0], dur: 2.4, expr: 'happy' },
  walk:      { body: { y: [0, -4, 0, -4, 0] }, legL: [22, -22, 22], legR: [-22, 22, -22], armL: [-25, 25, -25], armR: [25, -25, 25], dur: 0.8, expr: 'happy' },
  run:       { body: { y: [0, -9, 0, -9, 0], rotate: [6, 6] }, legL: [40, -40, 40], legR: [-40, 40, -40], armL: [-50, 50, -50], armR: [50, -50, 50], dur: 0.45, expr: 'happy' },
  jump:      { body: { y: [0, 6, -40, 0] }, legL: [0, 25, -10, 0], legR: [0, -25, 10, 0], armL: [10, 40, 150, 10], armR: [-10, -40, -150, -10], dur: 0.9, expr: 'happy', sparkle: true },
  dance:     { body: { y: [0, -6, 0, -6, 0], rotate: [-8, 8, -8] }, legL: [15, -10, 15], legR: [-10, 15, -10], armL: [140, 100, 140], armR: [-100, -140, -100], head: [-10, 10, -10], dur: 0.9, expr: 'happy', sparkle: true },
  wave:      { body: { y: [0, -2, 0] }, armL: [8, 10, 8], armR: [-150, -120, -150, -120, -150], head: [0, 6, 0], dur: 1.1, expr: 'happy' },
  think:     { body: { y: [0, -1, 0] }, armL: [8, 8], armR: [-130, -135, -130], head: [8, 12, 8], dur: 2.2, expr: 'thinking', question: true },
  confused:  { body: { rotate: [-3, 3, -3] }, armL: [100, 110, 100], armR: [-100, -110, -100], head: [-14, 14, -14], dur: 1.6, expr: 'surprised', question: true },
  celebrate: { body: { y: [0, -18, 0] }, legL: [0, 15, 0], legR: [0, -15, 0], armL: [160, 130, 160], armR: [-160, -130, -160], dur: 0.6, expr: 'happy', sparkle: true },
  sleep:     { body: { y: [0, 1, 0], rotate: [8, 8] }, armL: [5, 5], armR: [-5, -5], head: [16, 18, 16], dur: 3, expr: 'sleepy', zzz: true },
  talk:      { body: { y: [0, -2, 0] }, armL: [10, 30, 10], armR: [-20, -45, -20], head: [-3, 3, -3], dur: 1, expr: 'talk' },
  surprised: { body: { y: [0, -10, 0] }, armL: [70, 80], armR: [-70, -80], dur: 0.5, expr: 'surprised' },
  sad:       { body: { y: [0, 2, 0] }, armL: [2, 4, 2], armR: [-2, -4, -2], head: [10, 12, 10], dur: 2.5, expr: 'sad' },
  encourage: { body: { y: [0, -3, 0] }, armL: [10, 10], armR: [-120, -95, -120], head: [-4, 4, -4], dur: 0.9, expr: 'smirk' },
  sit:       { body: { y: [26, 26] }, legL: [-80, -80], legR: [-80, -80], armL: [30, 34, 30], armR: [-30, -34, -30], dur: 2.5, expr: 'happy' },
  fly:       { body: { y: [0, -10, 0], rotate: [-4, 4, -4] }, legL: [30, 35, 30], legR: [25, 30, 25], armL: [90, 70, 90], armR: [-90, -70, -90], dur: 1.4, expr: 'happy' },
};

interface Rig {
  shoulderL: [number, number]; shoulderR: [number, number]; hipL: [number, number]; hipR: [number, number];
  armLen: number; legLen: number; limb: string; limbW: number;
  face: [number, number, number]; // cx, cy, scale
  hatAt: [number, number];
  foot: (side: 'L' | 'R') => ReactNode; hand: (side: 'L' | 'R') => ReactNode;
  back?: ReactNode; body: ReactNode; front?: (pose: Pose) => ReactNode; propR?: ReactNode;
  brows?: 'stern' | 'soft';
}

const shoe = (c: string, sole = '#F8FAFC') => (side: 'L' | 'R') => (
  <g><ellipse cx={side === 'L' ? -6 : 6} cy={4} rx={15} ry={8} fill={c} /><rect x={side === 'L' ? -21 : -9} y={7} width={30} height={5} rx={2.5} fill={sole} /><path d={side === 'L' ? 'M-12 0 l8 0 M-12 3 l8 0' : 'M4 0 l8 0 M4 3 l8 0'} stroke="#fff" strokeWidth={1.5} /></g>);
const ballHand = (c: string, r = 7) => () => <circle r={r} fill={c} />;

const RIGS: Record<CharacterId, Rig> = {
  tungtung: {
    shoulderL: [64, 118], shoulderR: [136, 118], hipL: [86, 186], hipR: [114, 186], armLen: 46, legLen: 52, limb: '#8B5A2B', limbW: 8,
    face: [100, 88, 1.05], hatAt: [100, 42], brows: 'stern',
    foot: () => <ellipse cx={0} cy={3} rx={12} ry={6} fill="#6B3F1D" />, hand: ballHand('#A0682F', 7),
    body: (<g>
      <rect x={58} y={36} width={84} height={156} rx={40} fill="#C68B4E" stroke="#8B5A2B" strokeWidth={4} />
      <ellipse cx={100} cy={40} rx={34} ry={9} fill="#E2B07A" stroke="#8B5A2B" strokeWidth={3} />
      <ellipse cx={100} cy={40} rx={18} ry={4.5} fill="none" stroke="#B07438" strokeWidth={2} />
      <path d="M70 130 q10 18 0 40 M128 120 q-8 22 2 46 M100 150 q6 14 -2 30" stroke="#A0682F" strokeWidth={3} fill="none" strokeLinecap="round" />
    </g>),
    propR: (<g transform="rotate(-20)"><rect x={-6} y={-4} width={12} height={58} rx={6} fill="#D9A066" stroke="#8B5A2B" strokeWidth={3} /><rect x={-4} y={40} width={8} height={12} rx={3} fill="#8B5A2B" /></g>),
  },
  tralalero: {
    shoulderL: [62, 122], shoulderR: [138, 122], hipL: [86, 188], hipR: [114, 188], armLen: 34, legLen: 48, limb: '#93C5FD', limbW: 8,
    face: [100, 82, 1], hatAt: [100, 34],
    foot: shoe('#2563EB'), hand: () => <path d="M-8 -4 L10 0 L-8 8 Z" fill="#3B82F6" />,
    back: (<g><path d="M150 150 q30 -6 34 -36 q-14 12 -30 14 z" fill="#3B82F6" /><path d="M70 40 l-26 -22 l40 6 z" fill="#2563EB" /></g>),
    body: (<g>
      <path d="M100 26 C150 26 156 90 152 140 C148 182 128 200 100 200 C72 200 52 182 48 140 C44 90 50 26 100 26 Z" fill="#60A5FA" stroke="#2563EB" strokeWidth={4} />
      <path d="M100 96 C130 96 138 130 134 156 C130 182 116 194 100 194 C84 194 70 182 66 156 C62 130 70 96 100 96 Z" fill="#F8FAFC" />
      <path d="M126 118 l10 -4 M128 128 l10 -2 M128 138 l10 0" stroke="#2563EB" strokeWidth={3} strokeLinecap="round" />
    </g>),
  },
  cappuccina: {
    shoulderL: [80, 104], shoulderR: [120, 104], hipL: [92, 164], hipR: [108, 164], armLen: 44, legLen: 64, limb: '#F5D0B5', limbW: 6,
    face: [100, 60, 0.9], hatAt: [100, 18],
    foot: (side) => <g><path d={side === 'L' ? 'M-4 -2 L6 -2 L4 8 L-6 8 Z' : 'M-6 -2 L4 -2 L6 8 L-4 8 Z'} fill="#F472B6" /><path d="M-6 0 l12 0" stroke="#FBCFE8" strokeWidth={2} /></g>,
    hand: ballHand('#F5D0B5', 5),
    body: (<g>
      <rect x={92} y={86} width={16} height={12} fill="#F5D0B5" />
      <path d="M82 98 Q100 92 118 98 L114 150 Q100 156 86 150 Z" fill="#F472B6" stroke="#DB2777" strokeWidth={3} />
      <path d="M50 152 Q100 128 150 152 Q140 170 100 168 Q60 170 50 152 Z" fill="#FBCFE8" stroke="#F472B6" strokeWidth={3} />
      <path d="M58 156 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0 q8 8 16 0" stroke="#F472B6" strokeWidth={2} fill="none" />
      <path d="M134 40 q20 0 20 20 q0 20 -22 18" stroke="#E2E8F0" strokeWidth={7} fill="none" />
      <path d="M58 24 L142 24 L134 86 Q100 94 66 86 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth={4} />
      <ellipse cx={100} cy={24} rx={42} ry={10} fill="#A16207" />
      <ellipse cx={100} cy={22} rx={36} ry={7} fill="#D6A574" />
      <path d="M100 26 c-4 -6 -12 -2 -8 2 l8 6 l8 -6 c4 -4 -4 -8 -8 -2 z" fill="#FFF7ED" />
    </g>),
  },
  bombardiro: {
    shoulderL: [70, 128], shoulderR: [130, 128], hipL: [88, 186], hipR: [112, 186], armLen: 30, legLen: 36, limb: '#16A34A', limbW: 10,
    face: [92, 78, 0.95], hatAt: [92, 40],
    foot: () => <path d="M-10 0 h20 l4 6 h-28 z" fill="#15803D" />, hand: () => <path d="M-6 -2 l12 2 l-12 6 z" fill="#15803D" />,
    back: (<g>
      <path d="M20 118 L80 104 L80 140 L28 136 Z" fill="#CBD5E1" stroke="#64748B" strokeWidth={3} />
      <path d="M180 118 L120 104 L120 140 L172 136 Z" fill="#CBD5E1" stroke="#64748B" strokeWidth={3} />
      <circle cx={42} cy={124} r={6} fill="#EF4444" /><circle cx={158} cy={124} r={6} fill="#EF4444" />
      <path d="M100 196 l-18 30 h36 z" fill="#94A3B8" stroke="#64748B" strokeWidth={3} />
    </g>),
    body: (<g>
      <ellipse cx={100} cy={140} rx={42} ry={58} fill="#22C55E" stroke="#15803D" strokeWidth={4} />
      <ellipse cx={100} cy={150} rx={26} ry={40} fill="#BBF7D0" />
      <path d="M80 126 h40 M78 144 h44 M80 162 h40" stroke="#86EFAC" strokeWidth={3} />
      <path d="M60 60 C60 34 120 30 156 54 L178 62 C184 70 180 84 170 86 L120 98 C96 102 60 96 60 60 Z" fill="#22C55E" stroke="#15803D" strokeWidth={4} />
      <path d="M124 90 l6 8 l6 -8 l6 8 l6 -8 l6 7" stroke="#fff" strokeWidth={3} fill="none" strokeLinejoin="round" />
      <circle cx={170} cy={66} r={3} fill="#14532D" />
      <ellipse cx={74} cy={52} rx={22} ry={10} fill="#64748B" opacity={0.0} />
    </g>),
    front: () => (<motion.g style={{ transformBox: 'view-box', transformOrigin: '184px 70px' }} animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 0.35, ease: 'linear' }}>
      <ellipse cx={184} cy={70} rx={4} ry={22} fill="#94A3B8" /><circle cx={184} cy={70} r={4} fill="#475569" /></motion.g>),
  },
  chimpanzini: {
    shoulderL: [70, 122], shoulderR: [130, 122], hipL: [88, 192], hipR: [112, 192], armLen: 42, legLen: 44, limb: '#7C4A2D', limbW: 9,
    face: [100, 82, 0.95], hatAt: [100, 38],
    foot: () => <ellipse cx={0} cy={3} rx={13} ry={6} fill="#5B341F" />, hand: ballHand('#E8B48A', 7),
    body: (<g>
      <path d="M58 96 C50 160 70 204 100 204 C130 204 150 160 142 96 Z" fill="#FDE047" stroke="#CA8A04" strokeWidth={4} />
      <path d="M100 110 v86" stroke="#EAB308" strokeWidth={3} />
      <circle cx={100} cy={78} r={40} fill="#7C4A2D" />
      <circle cx={60} cy={78} r={10} fill="#7C4A2D" /><circle cx={140} cy={78} r={10} fill="#7C4A2D" />
      <circle cx={60} cy={78} r={5} fill="#E8B48A" /><circle cx={140} cy={78} r={5} fill="#E8B48A" />
      <path d="M72 70 C72 52 128 52 128 70 C136 96 118 112 100 112 C82 112 64 96 72 70 Z" fill="#E8B48A" />
      <path d="M58 98 C40 92 38 118 54 128 L66 104 Z M142 98 C160 92 162 118 146 128 L134 104 Z" fill="#FDE047" stroke="#CA8A04" strokeWidth={4} />
      <path d="M96 40 q4 -14 12 -16" stroke="#7C4A2D" strokeWidth={5} fill="none" strokeLinecap="round" />
    </g>),
  },
  patapim: {
    shoulderL: [66, 120], shoulderR: [134, 120], hipL: [86, 190], hipR: [114, 190], armLen: 48, legLen: 50, limb: '#7C5A3A', limbW: 6,
    face: [100, 84, 1], hatAt: [100, 30],
    foot: () => <ellipse cx={4} cy={3} rx={17} ry={7} fill="#4D3B2A" />, hand: () => <path d="M0 0 q8 -10 14 -4 q-6 2 -14 4 z M0 0 q-2 -12 6 -14 q0 8 -6 14 z" fill="#84CC16" />,
    body: (<g>
      <path d="M62 50 C62 30 138 30 138 50 L144 190 C120 200 80 200 56 190 Z" fill="#8B6B47" stroke="#5B4330" strokeWidth={4} />
      <path d="M76 120 q6 30 -2 60 M124 110 q-4 30 4 66" stroke="#6B4F35" strokeWidth={3} fill="none" />
      <path d="M58 150 q20 -10 30 6 q12 -14 30 0 q14 -10 28 4 L144 190 C120 200 80 200 56 190 Z" fill="#65A30D" opacity={0.85} />
      <path d="M100 92 C96 92 94 120 104 132 C116 140 130 130 122 120 C114 112 108 100 100 92 Z" fill="#FDA4AF" stroke="#E11D48" strokeWidth={2.5} />
      <path d="M54 44 C60 10 140 10 146 44 C130 32 70 32 54 44 Z" fill="#4D7C0F" />
      <ellipse cx={70} cy={30} rx={16} ry={9} fill="#65A30D" transform="rotate(-25 70 30)" />
      <ellipse cx={130} cy={30} rx={16} ry={9} fill="#65A30D" transform="rotate(25 130 30)" />
      <ellipse cx={100} cy={18} rx={10} ry={15} fill="#84CC16" />
    </g>),
  },
};

const HATS: Record<string, (x: number, y: number) => ReactNode> = {
  songkok: (x, y) => <g><rect x={x - 24} y={y - 18} width={48} height={20} rx={4} fill="#111827" /><rect x={x - 24} y={y - 2} width={48} height={4} fill="#374151" /></g>,
  cap: (x, y) => <g><path d={`M${x - 26} ${y} Q${x} ${y - 34} ${x + 26} ${y} Z`} fill="#F59E0B" /><rect x={x} y={y - 4} width={34} height={6} rx={3} fill="#D97706" /></g>,
  crown: (x, y) => <path d={`M${x - 20} ${y} l4 -18 l8 10 l8 -16 l8 16 l8 -10 l4 18 z`} fill="#FBBF24" stroke="#D97706" strokeWidth={2} />,
  goggles: (x, y) => <g><rect x={x - 26} y={y + 10} width={52} height={6} fill="#78350F" /><circle cx={x - 12} cy={y + 13} r={9} fill="#7DD3FC" stroke="#78350F" strokeWidth={3} /><circle cx={x + 12} cy={y + 13} r={9} fill="#7DD3FC" stroke="#78350F" strokeWidth={3} /></g>,
  shades: (x, y) => <g><rect x={x - 26} y={y + 34} width={22} height={11} rx={4} fill="#111827" /><rect x={x + 4} y={y + 34} width={22} height={11} rx={4} fill="#111827" /><rect x={x - 4} y={y + 37} width={8} height={3} fill="#111827" /></g>,
  graduate: (x, y) => <g><path d={`M${x - 30} ${y - 6} L${x} ${y - 18} L${x + 30} ${y - 6} L${x} ${y + 6} Z`} fill="#1E293B" /><rect x={x - 14} y={y - 4} width={28} height={10} fill="#1E293B" /><path d={`M${x + 22} ${y - 6} v16`} stroke="#FBBF24" strokeWidth={3} /></g>,
};

function Face({ cx, cy, s, expr, stern, still }: { cx: number; cy: number; s: number; expr: Expr; stern?: boolean; still?: boolean }) {
  const eyeDy = expr === 'sleepy' ? 0 : 0;
  const mouth: Record<Expr, ReactNode> = {
    happy: <path d="M-12 14 Q0 26 12 14" stroke="#1F2937" strokeWidth={3.5} fill="#7F1D1D" strokeLinecap="round" />,
    smirk: <path d="M-10 16 Q4 22 12 12" stroke="#1F2937" strokeWidth={3.5} fill="none" strokeLinecap="round" />,
    neutral: <path d="M-8 17 L8 17" stroke="#1F2937" strokeWidth={3.5} strokeLinecap="round" />,
    stern: <path d="M-9 18 Q0 14 9 18" stroke="#1F2937" strokeWidth={3.5} fill="none" strokeLinecap="round" />,
    surprised: <ellipse cx={0} cy={18} rx={6} ry={8} fill="#7F1D1D" stroke="#1F2937" strokeWidth={3} />,
    sad: <path d="M-10 21 Q0 12 10 21" stroke="#1F2937" strokeWidth={3.5} fill="none" strokeLinecap="round" />,
    sleepy: <path d="M-6 18 Q0 20 6 18" stroke="#1F2937" strokeWidth={3} fill="none" />,
    thinking: <path d="M-4 18 L10 15" stroke="#1F2937" strokeWidth={3.5} strokeLinecap="round" />,
    talk: still ? <ellipse cx={0} cy={17} rx={7} ry={4} fill="#7F1D1D" stroke="#1F2937" strokeWidth={3} />
      : <motion.ellipse cx={0} cy={17} rx={7} fill="#7F1D1D" stroke="#1F2937" strokeWidth={3} animate={{ ry: [2, 7, 3, 6, 2] }} transition={{ repeat: Infinity, duration: 0.6 }} />,
  };
  const browTilt = expr === 'surprised' ? -10 : expr === 'sad' ? 14 : expr === 'thinking' ? -14 : stern ? -16 : 0;
  return (
    <g transform={`translate(${cx} ${cy}) scale(${s})`}>
      {expr === 'sleepy' ? (<>
        <path d="M-22 0 q8 6 14 0" stroke="#1F2937" strokeWidth={3.5} fill="none" strokeLinecap="round" />
        <path d="M8 0 q8 6 14 0" stroke="#1F2937" strokeWidth={3.5} fill="none" strokeLinecap="round" />
      </>) : (
        <motion.g animate={still ? undefined : { scaleY: [1, 1, 0.1, 1] }} transition={{ repeat: Infinity, duration: 3.6, times: [0, 0.92, 0.96, 1] }} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
          <ellipse cx={-14} cy={eyeDy} rx={9} ry={expr === 'surprised' ? 12 : 10} fill="#fff" stroke="#1F2937" strokeWidth={2.5} />
          <ellipse cx={14} cy={eyeDy} rx={9} ry={expr === 'surprised' ? 12 : 10} fill="#fff" stroke="#1F2937" strokeWidth={2.5} />
          <circle cx={expr === 'thinking' ? -11 : -13} cy={expr === 'thinking' ? -3 : 1} r={4.5} fill="#111827" />
          <circle cx={expr === 'thinking' ? 17 : 15} cy={expr === 'thinking' ? -3 : 1} r={4.5} fill="#111827" />
          <circle cx={-12} cy={-1} r={1.5} fill="#fff" /><circle cx={16} cy={-1} r={1.5} fill="#fff" />
        </motion.g>
      )}
      <path d="M-24 -16 L-6 -14" stroke="#1F2937" strokeWidth={3.5} strokeLinecap="round" transform={`rotate(${-browTilt} -15 -15)`} />
      <path d="M6 -14 L24 -16" stroke="#1F2937" strokeWidth={3.5} strokeLinecap="round" transform={`rotate(${expr === 'confused' as Expr ? 10 : browTilt} 15 -15)`} />
      {mouth[expr]}
    </g>
  );
}

function Limb({ at, len, color, width, angles, dur, still, children }: { at: [number, number]; len: number; color: string; width: number; angles?: number[]; dur: number; still?: boolean; children?: ReactNode }) {
  const a = angles ?? [0, 0];
  return (
    <motion.g style={{ transformBox: 'view-box', transformOrigin: `${at[0]}px ${at[1]}px` }}
      initial={false} animate={{ rotate: still ? a[0] : a }} transition={{ repeat: still ? 0 : Infinity, duration: dur, ease: 'easeInOut' }}>
      <line x1={at[0]} y1={at[1]} x2={at[0]} y2={at[1] + len} stroke={color} strokeWidth={width} strokeLinecap="round" />
      <g transform={`translate(${at[0]} ${at[1] + len})`}>{children}</g>
    </motion.g>
  );
}

export interface CharacterProps { id: CharacterId; pose?: Pose; size?: number; costume?: string; still?: boolean; flip?: boolean; className?: string; title?: string }

export const Character = memo(function Character({ id, pose = 'idle', size = 120, costume, still, flip, className, title }: CharacterProps) {
  const r = RIGS[id]; const p = POSES[pose];
  const t: Transition = { repeat: still ? 0 : Infinity, duration: p.dur, ease: 'easeInOut' };
  const hatKey = costume?.split(':')[1];
  const bodyAnim = still ? undefined : p.body;
  return (
    <svg viewBox="0 0 200 260" width={size} height={size * 1.3} className={className} role="img" aria-label={title ?? id}
      style={{ overflow: 'visible', transform: flip ? 'scaleX(-1)' : undefined }}>
      <ellipse cx={100} cy={252} rx={pose === 'jump' ? 30 : 44} ry={7} fill="#0F172A" opacity={0.12} />
      <motion.g animate={bodyAnim} transition={t} style={{ transformBox: 'view-box', transformOrigin: '100px 200px' }}>
        {r.back}
        <Limb at={r.hipL} len={r.legLen} color={r.limb} width={r.limbW + 2} angles={p.legL} dur={p.dur} still={still}>{r.foot('L')}</Limb>
        <Limb at={r.hipR} len={r.legLen} color={r.limb} width={r.limbW + 2} angles={p.legR} dur={p.dur} still={still}>{r.foot('R')}</Limb>
        <Limb at={r.shoulderL} len={r.armLen} color={r.limb} width={r.limbW} angles={p.armL} dur={p.dur} still={still}>{r.hand('L')}</Limb>
        <motion.g animate={still ? undefined : { rotate: p.head ?? [0, 0] }} transition={t} style={{ transformBox: 'view-box', transformOrigin: '100px 150px' }}>
          {r.body}
          <Face cx={r.face[0]} cy={r.face[1]} s={r.face[2]} expr={id === 'tungtung' && p.expr === 'happy' ? 'smirk' : p.expr} stern={r.brows === 'stern'} still={still} />
          {hatKey && HATS[hatKey]?.(r.hatAt[0], r.hatAt[1])}
        </motion.g>
        <Limb at={r.shoulderR} len={r.armLen} color={r.limb} width={r.limbW} angles={p.armR} dur={p.dur} still={still}>{r.hand('R')}{r.propR}</Limb>
        {r.front?.(pose)}
      </motion.g>
      {p.zzz && !still && <motion.text x={150} y={40} fontSize={22} fontWeight={900} fill="#7C3AED" animate={{ y: [40, 10], opacity: [1, 0] }} transition={{ repeat: Infinity, duration: 2 }}>z</motion.text>}
      {p.question && <text x={150} y={36} fontSize={34} fontWeight={900} fill="#F59E0B">?</text>}
      {p.sparkle && !still && [0, 1, 2].map((i) => (
        <motion.text key={i} x={30 + i * 70} y={30} fontSize={18} animate={{ y: [40, 0], opacity: [0, 1, 0] }} transition={{ repeat: Infinity, duration: 1.2, delay: i * 0.3 }}>✦</motion.text>))}
    </svg>
  );
});

/** Round avatar (head & shoulders crop). */
export function CharacterAvatar({ id, size = 44, color, costume }: { id: CharacterId; size?: number; color?: string; costume?: string }) {
  return (
    <div className="relative shrink-0 overflow-hidden rounded-full ring-2 ring-white dark:ring-slate-700" style={{ width: size, height: size, background: color ?? '#EDE9FE' }}>
      <div className="absolute left-1/2 -translate-x-1/2" style={{ top: size * 0.04 }}><Character id={id} size={size * 1.05} still costume={costume} /></div>
    </div>
  );
}
