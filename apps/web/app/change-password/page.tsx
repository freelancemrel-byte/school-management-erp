'use client';
import { useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { useAuth } from '@/components/auth';
import { btnPrimary, btnSecondary, cardCls, inputCls, labelCls } from '@/components/ui';
import { api, ApiError } from '@/lib/api';

export default function ChangePasswordPage() {
  const { user, loading, refresh, logout } = useAuth();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword.length < 8) { setError('New password must be at least 8 characters.'); return; }
    if (newPassword !== confirm) { setError('New password and confirmation do not match.'); return; }
    if (newPassword === currentPassword) { setError('New password must differ from the current password.'); return; }
    setBusy(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      await refresh();
      router.replace('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password change failed. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className={`${cardCls} w-full max-w-md p-6 sm:p-8`}>
        <h1 className="text-2xl font-bold">Change Password</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          {user?.mustChangePassword
            ? 'Your account requires a password change before you continue.'
            : 'Set a new password for your account.'}
        </p>
        {error && (
          <div className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">{error}</div>
        )}
        <form onSubmit={submit} className="mt-5 space-y-4">
          <div>
            <label className={labelCls} htmlFor="current">Current password</label>
            <input id="current" className={inputCls} type="password" required autoComplete="current-password"
              value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="new">New password</label>
            <input id="new" className={inputCls} type="password" required autoComplete="new-password"
              value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
          </div>
          <div>
            <label className={labelCls} htmlFor="confirm">Confirm new password</label>
            <input id="confirm" className={inputCls} type="password" required autoComplete="new-password"
              value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <button type="submit" className={`${btnPrimary} w-full py-2.5`} disabled={busy}>
            {busy ? 'Updating…' : 'Update Password & Continue'}
          </button>
          <button
            type="button" className={`${btnSecondary} w-full`}
            onClick={async () => { await logout(); router.replace('/login'); }}
          >
            Sign out instead
          </button>
        </form>
      </div>
    </main>
  );
}
