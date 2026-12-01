import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function IconButton({ active, danger, className = '', children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button
      {...p}
      className={`inline-flex items-center justify-center h-8 min-w-8 px-2 rounded-md border text-[12px] font-medium transition-colors select-none
      disabled:opacity-35 disabled:pointer-events-none
      ${active ? 'bg-accent/15 border-accent/60 text-accent' : danger ? 'border-line text-muted hover:text-accent hover:border-accent/50' : 'border-line text-fg hover:bg-white/5 hover:border-[#343a46]'} ${className}`}
    >
      {children}
    </button>
  );
}

export const Label = ({ children }: { children: ReactNode }) => (
  <span className="text-[10px] uppercase tracking-[0.14em] text-muted">{children}</span>
);

export const Icon = {
  rec: <svg width="14" height="14" viewBox="0 0 14 14"><circle cx="7" cy="7" r="5.5" fill="currentColor" /></svg>,
  stop: <svg width="14" height="14" viewBox="0 0 14 14"><rect x="2.5" y="2.5" width="9" height="9" rx="1.5" fill="currentColor" /></svg>,
  play: <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3.5 2l8 5-8 5z" fill="currentColor" /></svg>,
  pause: <svg width="14" height="14" viewBox="0 0 14 14"><rect x="3" y="2.5" width="3" height="9" rx="1" fill="currentColor" /><rect x="8" y="2.5" width="3" height="9" rx="1" fill="currentColor" /></svg>,
  rewind: <svg width="14" height="14" viewBox="0 0 14 14"><rect x="2" y="2.5" width="2" height="9" fill="currentColor" /><path d="M12 2.5v9L5.5 7z" fill="currentColor" /></svg>,
  undo: <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M4.5 3L2 5.5 4.5 8" /><path d="M2.5 5.5H8a3.5 3.5 0 010 7H5" /></svg>,
  redo: <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9.5 3L12 5.5 9.5 8" /><path d="M11.5 5.5H6a3.5 3.5 0 000 7h3" /></svg>,
  trash: <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 4h9M5.5 4V2.5h3V4M4 4l.5 7.5h5L10 4" /></svg>,
  mic: <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"><rect x="5" y="1.5" width="4" height="7" rx="2" /><path d="M3 7a4 4 0 008 0M7 11v1.8" /></svg>,
  plus: <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M6 2v8M2 6h8" /></svg>,
  minus: <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M2 6h8" /></svg>,
};
