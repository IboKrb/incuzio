import { create } from 'zustand';
import type { AppConfig, User } from '../../shared/types.ts';
import { api, setUnauthorizedHandler } from '../lib/api.ts';
import { live } from '../lib/socket.ts';

interface AuthState {
  me: User | null;
  config: AppConfig | null;
  ready: boolean;
  init: () => Promise<void>;
  login: (identifier: string, password: string) => Promise<void>;
  register: (body: { username: string; email?: string; displayName?: string; password: string; invite?: string }) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (body: { displayName?: string; color?: string }) => Promise<void>;
  /** Profilbild setzen (data:-Adresse) oder entfernen (null) */
  setAvatar: (image: string | null) => Promise<void>;
}

export const useAuth = create<AuthState>((set) => ({
  me: null,
  config: null,
  ready: false,

  async init() {
    const [config, me] = await Promise.all([
      api.get<AppConfig>('/config').catch(() => null),
      api.get<{ user: User }>('/me').then((r) => r.user).catch(() => null),
    ]);
    set({ config, me, ready: true });
    if (me) live.start();
  },

  async login(identifier, password) {
    const { user } = await api.post<{ user: User }>('/auth/login', { identifier, password });
    set({ me: user });
    live.start();
  },

  async register(body) {
    const { user } = await api.post<{ user: User }>('/auth/register', body);
    set((s) => ({ me: user, config: s.config ? { ...s.config, firstUser: false } : s.config }));
    live.start();
  },

  async logout() {
    await api.post('/auth/logout').catch(() => {});
    live.stop();
    set({ me: null });
  },

  async updateProfile(body) {
    const { user } = await api.patch<{ user: User }>('/me', body);
    set({ me: user });
  },

  async setAvatar(image) {
    const { user } = image ? await api.put<{ user: User }>('/me/avatar', { image }) : await api.del<{ user: User }>('/me/avatar');
    set({ me: user });
  },
}));

setUnauthorizedHandler(() => {
  live.stop();
  useAuth.setState({ me: null });
});
