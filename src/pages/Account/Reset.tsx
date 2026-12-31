import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../../services/api';
import { Header } from '../../components/ui';

export default function Reset() {
  const token = useLocation().hash.slice(1);
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  return (
    <div className="mx-auto max-w-md">
      <Header title="Choose a new password" />
      <form className="card space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        try { await api('/auth/reset', { method: 'POST', body: { token, password: new FormData(e.currentTarget).get('password') } }); setDone(true); setMessage('Password updated.'); }
        catch (err) { setMessage((err as Error).message); }
      }}>
        {!done && <><input name="password" type="password" className="field" minLength={8} required placeholder="New password" aria-label="New password" autoComplete="new-password" /><button className="btn w-full">Save password</button></>}
        {message && <p role="alert">{message}</p>}
        {done && <Link to="/account" className="btn w-full">Sign in</Link>}
      </form>
    </div>
  );
}
