import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type AppearancePreference = "light" | "dark" | "system";

interface AppearanceContextValue {
  preference: AppearancePreference;
  setPreference: (preference: AppearancePreference) => void;
}

const STORAGE_KEY = "robotics-quizzes-appearance";
const AppearanceContext = createContext<AppearanceContextValue | null>(null);

function readPreference(): AppearancePreference {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch {
    return "system";
  }
  return "system";
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<AppearancePreference>(readPreference);

  useLayoutEffect(() => {
    const systemPreference = window.matchMedia("(prefers-color-scheme: dark)");
    const applyPreference = () => {
      document.documentElement.dataset.theme = preference === "system"
        ? (systemPreference.matches ? "dark" : "light")
        : preference;
    };

    applyPreference();
    if (preference !== "system") return undefined;
    systemPreference.addEventListener("change", applyPreference);
    return () => systemPreference.removeEventListener("change", applyPreference);
  }, [preference]);

  const setPreference = useCallback((nextPreference: AppearancePreference) => {
    window.localStorage.setItem(STORAGE_KEY, nextPreference);
    setPreferenceState(nextPreference);
  }, []);

  const value = useMemo(() => ({ preference, setPreference }), [preference, setPreference]);
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}

export function useAppearance() {
  const value = useContext(AppearanceContext);
  if (!value) throw new Error("useAppearance must be used within AppearanceProvider.");
  return value;
}
