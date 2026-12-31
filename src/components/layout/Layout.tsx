import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation, useOutlet } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useCart } from '../../store/cart';
import { useMenu } from '../../store/menu';
import { useAuth } from '../../store/auth';
import { ErrorState, Loading } from '../ui';

const Bag = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M5 8h14l-1 12H6L5 8zM9 8V6a3 3 0 016 0v2" /></svg>;

export function Layout() {
  const { menu, error, load } = useMenu();
  const count = useCart((s) => s.lines.reduce((n, l) => n + l.quantity, 0));
  const { pathname } = useLocation();
  const outlet = useOutlet();
  const [online, setOnline] = useState(navigator.onLine);
  const loadUser = useAuth((s) => s.load);
  useEffect(() => { loadUser(); }, [loadUser]);
  useEffect(() => {
    load();
    const sync = () => { setOnline(navigator.onLine); if (navigator.onLine) load(); };
    const visible = () => { if (!document.hidden) load(); };
    addEventListener('online', sync); addEventListener('offline', sync); document.addEventListener('visibilitychange', visible);
    return () => { removeEventListener('online', sync); removeEventListener('offline', sync); document.removeEventListener('visibilitychange', visible); };
  }, [load]);
  useEffect(() => { scrollTo(0, 0); }, [pathname]);
  const floating = pathname === '/' || pathname === '/menu';

  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
      <nav className="mx-auto hidden max-w-6xl items-center gap-8 px-8 pt-6 md:flex" aria-label="Main">
        <Link to="/" className="mr-auto flex items-center gap-2 text-xl font-medium">{menu?.restaurant.logo && <img src={menu.restaurant.logo} alt="" className="h-9 w-9 rounded-full object-cover" />}{menu?.restaurant.name}</Link>
        <NavLink to="/menu">Menu</NavLink>
        <NavLink to="/account">Account</NavLink>
        <NavLink to="/bag" className="flex items-center gap-2"><Bag /> Bag ({count})</NavLink>
      </nav>
      {!online && <div role="alert" className="bg-black py-2 text-center text-sm text-white">You are offline. Your bag is saved.</div>}
      <main id="main" className="mx-auto min-h-dvh w-full max-w-[480px] px-5 pb-32 md:max-w-6xl md:px-8">
        {!menu ? (error ? <div className="pt-10"><ErrorState message={error} retry={load} /></div> : <Loading />) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={pathname} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {outlet}
            </motion.div>
          </AnimatePresence>
        )}
      </main>
      {floating && (
        <Link to="/bag" aria-label={`Bag, ${count} items`} className="btn fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] right-5 z-30 shadow-soft md:hidden">
          <Bag /> <motion.span key={count} initial={{ scale: 1.5 }} animate={{ scale: 1 }}>{count}</motion.span>
        </Link>
      )}
    </>
  );
}
