import { useEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { money } from '../../utils/money';

export function Price({ value, currency, className = '' }: { value: number; currency: string; className?: string }) {
  return (
    <span className={`relative inline-block overflow-hidden align-bottom font-medium ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={value} className="inline-block" initial={{ y: '100%', opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: '-100%', opacity: 0 }}>
          {money(value, currency)}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
export function Stepper({ value, min = 0, max, label, onChange }: { value: number; min?: number; max: number; label: string; onChange: (n: number, from: HTMLElement) => void }) {
  const b = 'grid h-11 w-11 place-items-center rounded-full border border-line bg-card text-lg disabled:text-off';
  return (
    <div className="flex items-center gap-2">
      <button type="button" className={b} disabled={value <= min} onClick={(e) => onChange(value - 1, e.currentTarget)} aria-label={`Fewer ${label}`}>−</button>
      <span className="w-5 text-center font-medium tabular-nums" aria-live="polite">{value}</span>
      <button type="button" className={b} disabled={value >= max} onClick={(e) => onChange(value + 1, e.currentTarget)} aria-label={`More ${label}`}>+</button>
    </div>
  );
}
export function Header({ title, right }: { title: string; right?: ReactNode }) {
  const nav = useNavigate();
  return (
    <header className="flex items-center gap-3 py-4">
      <button className="grid h-11 w-11 place-items-center rounded-full bg-card" onClick={() => (history.state?.idx > 0 ? nav(-1) : nav('/'))} aria-label="Back">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M15 5l-7 7 7 7" /></svg>
      </button>
      <h1 className="flex-1 text-xl">{title}</h1>
      {right}
    </header>
  );
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="card flex flex-col items-center gap-3 py-12 text-center"><h2 className="text-lg">{title}</h2>{children}</div>
);
export const Loading = () => (
  <div role="status" aria-label="Loading" className="space-y-3 py-4">{[0, 1, 2].map((i) => <div key={i} className="h-28 animate-pulse rounded-3xl bg-card" />)}</div>
);
export const ErrorState = ({ message, retry }: { message: string; retry: () => void }) => (
  <Empty title="Something went wrong"><p className="muted" role="alert">{message}</p><button className="btn" onClick={retry}>Try again</button></Empty>
);
export function Confirm({ open, title, action, onConfirm, onClose }: { open: boolean; title: string; action: string; onConfirm: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open && !ref.current?.open) ref.current?.showModal(); if (!open) ref.current?.close(); }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} className="w-[min(90vw,360px)] rounded-3xl p-5 backdrop:bg-black/40">
      <h2 className="mb-4 text-lg">{title}</h2>
      <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={onClose}>Keep</button><button className="btn flex-1" onClick={onConfirm}>{action}</button></div>
    </dialog>
  );
}
