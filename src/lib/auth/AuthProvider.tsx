'use client';

/** Knows who is signed in. When the person changes it switches the app's data to that person's own (or to nothing when nobody is signed in). */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/auth/supabase';
import { switchUser } from '@/lib/state/store';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';
interface AuthValue { status: AuthStatus; user: User | null; configured: boolean }

const AuthContext = createContext<AuthValue>({ status: 'loading', user: null, configured: true });
export const useAuth = () => useContext(AuthContext);

const nameOf = (user: User) => {
  const given = typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name.trim() : '';
  return given || (user.email ?? '').split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<AuthValue>({ status: 'loading', user: null, configured: true });

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) { setValue({ status: 'signedOut', user: null, configured: false }); void switchUser(null); return; }
    let live = true;
    const apply = (user: User | null) => {
      if (!live) return;
      // The data is switched first, so no page ever shows the previous person's learners to the new one.
      void switchUser(user?.id ?? null, user ? { name: nameOf(user), email: user.email ?? '' } : undefined)
        .then(() => { if (live) setValue({ status: user ? 'signedIn' : 'signedOut', user, configured: true }); });
    };
    void supabase.auth.getSession().then(({ data }) => apply(data.session?.user ?? null));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => { apply(session?.user ?? null); });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, []);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
