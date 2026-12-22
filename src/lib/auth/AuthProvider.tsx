'use client';

/** Knows who is signed in. When the person changes it switches the app's data to that person's own (or to nothing when nobody is signed in). */

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { getSupabase } from '@/lib/auth/supabase';
import { markIntroSeen } from '@/lib/auth/intro';
import { switchUser } from '@/lib/state/store';

/** recovery: the person opened a "reset password" link. They are not signed in to the app until the new password is saved. */
export type AuthStatus = 'loading' | 'signedOut' | 'recovery' | 'signedIn';

export const RECOVERY = 'gf-recovery'; // stays until the password is changed or the person signs out, even if the page is reloaded or closed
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
    const apply = (user: User | null, keepFlag = false) => {
      if (!live) return;
      if (!user && !keepFlag) window.localStorage.removeItem(RECOVERY); // only a real sign-out (or a start with no session) ends a reset in progress
      // A reset link signs the person in only to choose a new password: the app (and the person's data) stays closed until that is done.
      const recovery = Boolean(user) && window.localStorage.getItem(RECOVERY) === '1';
      if (user && !recovery) markIntroSeen(); // someone who has an account does not need the welcome slides
      // The data is switched first, so no page ever shows the previous person's learners to the new one.
      void switchUser(!user || recovery ? null : user.id, user && !recovery ? { name: nameOf(user), email: user.email ?? '' } : undefined)
        .then(() => { if (live) setValue({ status: !user ? 'signedOut' : recovery ? 'recovery' : 'signedIn', user, configured: true }); });
    };
    void supabase.auth.getSession().then(({ data }) => apply(data.session?.user ?? null));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') window.localStorage.setItem(RECOVERY, '1');
      if (event === 'SIGNED_OUT') window.localStorage.removeItem(RECOVERY);
      apply(session?.user ?? null, event !== 'SIGNED_OUT'); // a passing event without a session must not drop the reset while the new password is being typed
    });
    return () => { live = false; data.subscription.unsubscribe(); };
  }, []);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
