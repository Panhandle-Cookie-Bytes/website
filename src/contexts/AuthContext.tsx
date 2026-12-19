import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { getProfile } from "../services/profileService";
import type { Profile } from "../types/database";

interface AuthContextValue {
  user: User | null;
  profile: Profile | null;
  isPlatformAdmin: boolean;
  platformAdminLoading: boolean;
  platformAdminError: string | null;
  loading: boolean;
  profileLoading: boolean;
  profileError: string | null;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [platformAdminLoading, setPlatformAdminLoading] = useState(false);
  const [platformAdminError, setPlatformAdminError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    const client = supabase;

    let active = true;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      if (active) setUser(session?.user ?? null);
    });

    void client.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setProfileError(error.message);
        void client.auth.signOut().catch(() => undefined).finally(() => {
          if (active) setUser(null);
        });
      }
      setUser(data.session?.user ?? null);
      setLoading(false);
    }).catch((error: unknown) => {
      if (active) {
        setProfileError(error instanceof Error ? error.message : "Could not restore your sign-in.");
        setLoading(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setProfile(null);
      setIsPlatformAdmin(false);
      setPlatformAdminError(null);
      setPlatformAdminLoading(false);
      setProfileError(null);
      setProfileLoading(false);
      return;
    }

    let active = true;
    setProfile(null);
    setProfileLoading(true);
    setProfileError(null);
    void getProfile(user.id).then((nextProfile) => {
      if (active) setProfile(nextProfile);
    }).catch((error: unknown) => {
      if (active) {
        const message = error instanceof Error ? error.message : "Could not load your profile.";
        setProfileError(message);
        if (!user.is_anonymous && supabase) {
          void supabase.auth.signOut().catch(() => {
            if (active) setUser(null);
          }).finally(() => {
            if (active) setUser(null);
          });
        }
      }
    }).finally(() => {
      if (active) setProfileLoading(false);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user || user.is_anonymous || !supabase) {
      setIsPlatformAdmin(false);
      setPlatformAdminError(null);
      setPlatformAdminLoading(false);
      return;
    }

    let active = true;
    setPlatformAdminLoading(true);
    setPlatformAdminError(null);
    void Promise.resolve(supabase.rpc("is_platform_admin")).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setIsPlatformAdmin(false);
        setPlatformAdminError(error.message);
        return;
      }
      setIsPlatformAdmin(data === true);
    }).catch((error: unknown) => {
      if (!active) return;
      setIsPlatformAdmin(false);
      setPlatformAdminError(error instanceof Error ? error.message : "Could not verify platform administrator access.");
    }).finally(() => {
      if (active) setPlatformAdminLoading(false);
    });
    return () => {
      active = false;
    };
  }, [user?.id, user?.is_anonymous]);

  const refreshProfile = useCallback(async () => {
    if (!user) return;
    setProfileLoading(true);
    try {
      const nextProfile = await getProfile(user.id);
      setProfile(nextProfile);
      setProfileError(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not load your profile.";
      setProfileError(message);
      if (!user.is_anonymous && supabase) {
        try {
          await supabase.auth.signOut();
        } finally {
          setUser(null);
        }
      }
      throw error;
    } finally {
      setProfileLoading(false);
    }
  }, [user]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }, []);

  const value = useMemo(() => ({
    user,
    profile,
    isPlatformAdmin,
    platformAdminLoading,
    platformAdminError,
    loading,
    profileLoading,
    profileError,
    refreshProfile,
    signOut,
  }), [
    user,
    profile,
    isPlatformAdmin,
    platformAdminLoading,
    platformAdminError,
    loading,
    profileLoading,
    profileError,
    refreshProfile,
    signOut,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used within AuthProvider.");
  return value;
}
