import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';

const KRAFT = '#B8925F', KRAFT_DARK = '#9A7647', KRAFT_LIGHT = '#CBA876';
const STAGES = [900, 800, 800, 800, 700]; // plate, into box, close, confirm, fly

/** Purely presentational. The meal is saved to the bag before this mounts, so skipping loses nothing. */
export function PackingScene({ plate, onDone }: { plate: ReactNode; onDone: () => void }) {
  const [stage, setStage] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => (stage >= STAGES.length - 1 ? done.current() : setStage(stage + 1)), STAGES[stage]);
    return () => clearTimeout(t);
  }, [stage]);
  const ease = [0.4, 0, 0.2, 1] as const;
  return (
    <div className="fixed inset-0 z-40 flex flex-col items-center justify-center overflow-hidden bg-bg px-6">
      <motion.div className="relative h-[360px] w-[300px]" animate={stage === 4 ? { x: '42vw', y: '40vh', scale: 0.08, opacity: 0.2 } : {}} transition={{ duration: 0.7, ease }}>
        <motion.div className="absolute inset-x-6 top-0 z-10" animate={stage >= 1 ? { y: 120, scale: 0.62 } : { y: 20, scale: 1 }} transition={{ duration: 0.75, ease }}>
          <motion.div animate={{ opacity: stage >= 2 ? 0 : 1 }} transition={{ delay: stage >= 2 ? 0.3 : 0 }}>{plate}</motion.div>
        </motion.div>
        <motion.div className="absolute inset-x-4 bottom-0 h-52 [perspective:700px] drop-shadow-xl" initial={{ opacity: 0, y: 40 }} animate={stage >= 1 ? { opacity: 1, y: 0 } : {}} transition={{ ease }}>
          <div className="absolute inset-0 rounded-b-3xl rounded-t-md" style={{ background: KRAFT_DARK }} />
          <motion.div className="absolute inset-x-0 bottom-0 z-10 h-36 rounded-b-3xl" style={{ background: KRAFT }}
            animate={{ height: stage >= 2 ? 208 : 144 }} transition={{ duration: 0.6, ease }} />
          <motion.div className="absolute inset-x-0 -top-24 z-20 h-24 origin-bottom rounded-t-2xl" style={{ background: KRAFT_LIGHT }}
            animate={{ rotateX: stage >= 2 ? -180 : 0 }} transition={{ delay: stage === 2 ? 0.25 : 0, duration: 0.5, ease }} />
          {stage >= 3 && (
            <motion.div aria-hidden className="absolute left-1/2 top-0 z-20 -ml-5 w-10 origin-top" style={{ background: KRAFT_LIGHT, boxShadow: '0 0 0 1px rgba(0,0,0,0.08)' }}
              initial={{ height: 0 }} animate={{ height: 112 }} />
          )}
          {stage >= 2 && <div aria-hidden className="absolute inset-x-0 top-0 z-20 h-1" style={{ background: KRAFT_DARK }} />}
          {stage >= 3 && (
            <motion.div className="absolute left-1/2 top-24 z-30 -ml-7 grid h-14 w-14 place-items-center rounded-full bg-black text-white" initial={{ scale: 0 }} animate={{ scale: 1 }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 13l4 4L19 7" /></svg>
            </motion.div>
          )}
        </motion.div>
      </motion.div>
      <p role="status" className="mt-8 font-medium">{stage < 3 ? 'Packing your meal' : 'Packed with care'}</p>
      <button className="btn-ghost mt-4" onClick={() => done.current()} autoFocus>Skip</button>
    </div>
  );
}
