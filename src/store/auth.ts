import { create } from 'zustand';
import { api } from '../services/api';

export interface User { id: number; name: string; email: string; role: string; phone: string }
interface State { user: User | null; ready: boolean; load: () => Promise<void>; logout: () => Promise<void> }
export const useAuth = create<State>((set) => ({
  user: null, ready: false,
  load: async () => { try { set({ user: await api<User | null>('/auth/me'), ready: true }); } catch { set({ ready: true }); } },
  logout: async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); set({ user: null }); },
}));
