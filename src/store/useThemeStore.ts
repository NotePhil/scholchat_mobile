import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type ThemeMode = 'light' | 'dark';

interface ThemeState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => Promise<void>;
  toggleMode: () => Promise<void>;
  loadMode: () => Promise<void>;
}

const STORAGE_KEY = 'app_theme_mode';

/**
 * The app ALWAYS starts in light mode (same as the web app, whose theme is not persisted either).
 * Dark mode is a choice made for the current session with the header toggle; it is neither read
 * from the phone's own dark-mode setting nor restored at the next launch.
 */
export const useThemeStore = create<ThemeState>((set, get) => ({
  mode: 'light',

  loadMode: async () => {
    // Called on app start: nothing to restore. Drop the choice older versions used to save,
    // otherwise an app that was once switched to dark would keep starting dark.
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
    } catch {
      // best-effort
    }
  },

  setMode: async (mode: ThemeMode) => {
    set({ mode });
  },

  toggleMode: async () => {
    const next: ThemeMode = get().mode === 'dark' ? 'light' : 'dark';
    await get().setMode(next);
  },
}));
