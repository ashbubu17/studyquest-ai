import { Fragment, useState, type ReactNode } from 'react';
import { Modal } from './ui';

export interface GlossaryItem { term: string; meaning: string; meaning_alt?: string }

/** Renders **bold** keywords and makes glossary terms tappable for a definition popup. */
export function RichText({ text, glossary = [], className = '' }: { text: string; glossary?: GlossaryItem[]; className?: string }) {
  const [open, setOpen] = useState<GlossaryItem | null>(null);
  const terms = glossary.map((g) => g.term).filter(Boolean).sort((a, b) => b.length - a.length);
  const re = terms.length ? new RegExp(`\\b(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'gi') : null;

  const renderPlain = (s: string, keyBase: string, bold: boolean): ReactNode[] => {
    if (!re) return [bold ? <strong key={keyBase} className="font-extrabold text-brand-700 dark:text-brand-200">{s}</strong> : <Fragment key={keyBase}>{s}</Fragment>];
    const out: ReactNode[] = []; let last = 0; let m: RegExpExecArray | null; re.lastIndex = 0;
    while ((m = re.exec(s))) {
      if (m.index > last) out.push(bold ? <strong key={`${keyBase}-${last}`} className="font-extrabold text-brand-700 dark:text-brand-200">{s.slice(last, m.index)}</strong> : s.slice(last, m.index));
      const g = glossary.find((x) => x.term.toLowerCase() === m![0].toLowerCase())!;
      out.push(<button key={`${keyBase}-g${m.index}`} onClick={() => setOpen(g)}
        className={`underline decoration-dotted decoration-2 underline-offset-4 ${bold ? 'font-extrabold text-brand-700 dark:text-brand-200' : ''}`}>{m[0]}</button>);
      last = m.index + m[0].length;
    }
    if (last < s.length) out.push(bold ? <strong key={`${keyBase}-end`} className="font-extrabold text-brand-700 dark:text-brand-200">{s.slice(last)}</strong> : s.slice(last));
    return out;
  };

  const lines = text.split('\n');
  return (
    <div className={className}>
      {lines.map((line, li) => (
        <p key={li} className={li ? 'mt-2' : ''}>
          {line.split(/(\*\*[^*]+\*\*)/g).map((part, pi) => part.startsWith('**') && part.endsWith('**')
            ? renderPlain(part.slice(2, -2), `${li}-${pi}`, true) : renderPlain(part, `${li}-${pi}`, false))}
        </p>
      ))}
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.term}>
        <p className="text-lg">{open?.meaning}</p>
        {open?.meaning_alt && <p className="muted mt-2 text-sm">🌐 {open.meaning_alt}</p>}
      </Modal>
    </div>
  );
}
