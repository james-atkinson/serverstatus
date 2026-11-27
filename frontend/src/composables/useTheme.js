import { computed, ref } from "vue";

// "system" follows prefers-color-scheme; "dark"/"light" force a theme.
// index.html applies the stored choice before first paint (no flash), using
// the same storage key and attribute.
const STORAGE_KEY = "theme";
const ORDER = ["system", "dark", "light"];
const LABELS = { system: "System", dark: "Dark", light: "Light" };
const ICONS = { system: "monitor", dark: "moon", light: "sun" };

const readStored = () => {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return ORDER.includes(value) ? value : "system";
  } catch {
    return "system";
  }
};

const apply = (mode) => {
  const root = document.documentElement;
  if (mode === "system") delete root.dataset.theme;
  else root.dataset.theme = mode;
};

const mode = ref(readStored());

export const useTheme = () => {
  const cycle = () => {
    mode.value = ORDER[(ORDER.indexOf(mode.value) + 1) % ORDER.length];
    apply(mode.value);
    try {
      localStorage.setItem(STORAGE_KEY, mode.value);
    } catch {
      // Private mode or blocked storage: the choice lasts for this page only.
    }
  };
  return {
    mode,
    label: computed(() => LABELS[mode.value]),
    icon: computed(() => ICONS[mode.value]),
    next: computed(() => LABELS[ORDER[(ORDER.indexOf(mode.value) + 1) % ORDER.length]]),
    cycle
  };
};
