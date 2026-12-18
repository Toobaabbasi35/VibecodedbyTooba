import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { apiFetch, setStaffBearerToken } from '../api.ts';
import { signInWithGoogle } from '../../lib/firebase.ts';
import type { AuthenticatedEmployee } from '../../shared/types.ts';
import { ErrorBanner } from '../components/UiPrimitives.tsx';

export function StaffLoginView({
  onAuthenticated,
  onBackPublic,
}: {
  onAuthenticated: (emp: AuthenticatedEmployee) => void;
  onBackPublic: () => void;
}) {
  const [hasOwner, setHasOwner] = useState<boolean | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ hasOwner: boolean }>('/api/auth/status')
      .then((res) => setHasOwner(res.hasOwner))
      .catch(() => setHasOwner(true));
  }, []);

  async function handleGoogleLogin() {
    setLoading(true);
    setError(null);
    try {
      setStaffBearerToken(null);
      await signInWithGoogle();
      const me = await apiFetch<{ employee: AuthenticatedEmployee }>('/api/auth/me', {
        requireAuth: true,
      });
      onAuthenticated(me.employee);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google Sign-In could not be verified.'
      );
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordAuth(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint = hasOwner === false ? '/api/auth/claim-owner' : '/api/auth/login';
      const body =
        hasOwner === false
          ? { fullName, email, password }
          : { email, password };

      const res = await apiFetch<{
        token: string;
        employee: AuthenticatedEmployee;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setStaffBearerToken(res.token);
      onAuthenticated(res.employee);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] flex flex-col justify-center px-4 py-12">
      <div className="max-w-md w-full mx-auto">
        <button
          type="button"
          onClick={onBackPublic}
          className="inline-flex items-center gap-1.5 text-sm text-[#5C5450] hover:text-[#6E1E2B] mb-6 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Return to Customer Website
        </button>

        <div className="bg-white border border-[#E5DDD0] rounded-md p-8">
          <div className="mb-6">
            <div className="text-xs font-medium tracking-wider uppercase text-[#B8965A] mb-1">
              Mövenpick Hospitality Systems
            </div>
            <h1 className="font-serif text-3xl font-semibold text-[#231F20]">
              {hasOwner === false
                ? 'Initial Owner Account Setup'
                : 'Staff Management Portal'}
            </h1>
            <p className="text-sm text-[#5C5450] mt-1.5">
              {hasOwner === false
                ? 'No administrator has been registered yet. Claim the Owner/Administrator account or sign in with your authorized Google account.'
                : 'Sign in with your authorized staff credentials or Google workspace account.'}
            </p>
          </div>

          <ErrorBanner message={error} onDismiss={() => setError(null)} />

          <form onSubmit={handlePasswordAuth} className="space-y-4 mt-5">
            {hasOwner === false && (
              <div>
                <label className="block text-xs font-medium text-[#231F20] mb-1">
                  Owner Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g., Tariq Siddiqui"
                  className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white focus:outline-none focus:border-[#6E1E2B]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#231F20] mb-1">
                Staff Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@movenpick.example"
                className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white focus:outline-none focus:border-[#6E1E2B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#231F20] mb-1">
                Password
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full px-3 py-2 text-sm border border-[#D8CFC0] rounded bg-white focus:outline-none focus:border-[#6E1E2B]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#6E1E2B] text-white text-sm font-medium rounded hover:bg-[#54141F] disabled:opacity-60 transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              {loading
                ? 'Verifying...'
                : hasOwner === false
                ? 'Create Owner Account'
                : 'Sign In to Portal'}
            </button>
          </form>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-[#E5DDD0]" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="px-3 bg-white text-[#5C5450]">or</span>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogleLogin}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 border border-[#D8CFC0] bg-[#FAF7F2] text-[#231F20] text-sm font-medium rounded hover:bg-[#F3EDE3] disabled:opacity-60 transition-colors"
          >
            <ShieldCheck className="w-4 h-4 text-[#6E1E2B]" />
            Continue with Google Account
          </button>
        </div>
      </div>
    </div>
  );
}
