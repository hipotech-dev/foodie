import { create } from 'zustand';
import type { Menu } from '../../shared/types';
import { api } from '../services/api';

interface MenuState { menu: Menu | null; error: string | null; load: () => Promise<void> }
export const useMenu = create<MenuState>((set) => ({
  menu: null, error: null,
  load: async () => {
    try {
      const menu = await api<Menu>('/menu');
      set({ menu, error: null });
      document.title = menu.restaurant.name;
    } catch (e) { set({ error: (e as Error).message }); }
  },
}));
