'use client';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth';
import { btnPrimary, cardCls, inputCls, labelCls } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { safeInternalPath } from '@/lib/safe-url';

// Demo credentials are shown ONLY in development builds. A production
// build must never advertise seeded accounts/passwords.
const SHOW_DEMO = process.env.NODE_ENV !== 'production';
function postLoginTarget(): string {
  if (typeof window === 'undefined') return '/';
  // `next` is attacker-controllable: internal paths only (no open redirect).
  return safeInternalPath(new URLSearchParams(window.location.search).get('next'));
}

const DEMO_ACCOUNTS = [
  'admin', 'principal', 'viceprincipal', 'schooladmin', 'accountant', 'teacher',
  'hr', 'librarian', 'transport', 'receptionist', 'student', 'parent',
].map((name) => `${name}@school.local`);
const DEMO_PASSWORD = 'ChangeMe@123';

export default function LoginPage() {
  const { user, loading, login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && user) router.replace(user.mustChangePassword ? '/change-password' : postLoginTarget());
  }, [loading, user, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const u = await login(email.trim(), password);
      router.replace(u.mustChangePassword ? '/change-password' : postLoginTarget());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className={`${cardCls} w-full max-w-md p-6 sm:p-8`}>
        <div className="mb-6 text-center">
          <p className="text-4xl" aria-hidden>🎓</p>
          <h1 className="mt-2 text-2xl font-bold">School ERP</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Sign in to Greenwood International School
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className={labelCls} htmlFor="email">Email</label>
            <input
              id="email" className={inputCls} type="email" required autoComplete="username"
              placeholder="admin@school.local" value={email} onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls} htmlFor="password">Password</label>
            <input
              id="password" className={inputCls} type="password" required autoComplete="current-password"
              placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <button type="submit" className={`${btnPrimary} w-full py-2.5`} disabled={busy}>
            {busy ? 'Signing in…' : 'Sign In'}
          </button>
        </form>

        {SHOW_DEMO && (
        <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Demo accounts — tap to fill (password {DEMO_PASSWORD})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_ACCOUNTS.map((demoEmail) => (
              <button
                key={demoEmail}
                type="button"
                onClick={() => { setEmail(demoEmail); setPassword(DEMO_PASSWORD); setError(''); }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  email === demoEmail
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800'
                }`}
              >
                {demoEmail.split('@')[0]}
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-400">
            Demo accounts must change their password on first sign-in.
          </p>
        </div>
        )}
      </div>
    </main>
  );
}
