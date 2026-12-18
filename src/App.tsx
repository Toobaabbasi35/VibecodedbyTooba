import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { apiFetch, getStaffBearerToken } from './client/api.ts';
import { StaffLoginView } from './client/portal/StaffLoginView.tsx';
import { StaffPortal } from './client/portal/StaffPortal.tsx';
import { PublicWebsite } from './client/public/PublicWebsite.tsx';
import { auth } from './lib/firebase.ts';
import type { AuthenticatedEmployee } from './shared/types.ts';

export default function App() {
  const [surface, setSurface] = useState<'public' | 'portal'>(() =>
    window.location.pathname.startsWith('/portal') ? 'portal' : 'public'
  );
  const [employee, setEmployee] = useState<AuthenticatedEmployee | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (getStaffBearerToken()) return;
      if (!user) return;
      setCheckingAuth(true);
      try {
        const res = await apiFetch<{ employee: AuthenticatedEmployee }>('/api/auth/me', {
          requireAuth: true,
        });
        setEmployee(res.employee);
      } catch {
        setEmployee(null);
      } finally {
        setCheckingAuth(false);
      }
    });
    return () => unsub();
  }, []);

  function openPortal() {
    setSurface('portal');
    window.history.pushState({}, '', '/portal');
  }

  function openPublic() {
    setSurface('public');
    window.history.pushState({}, '', '/');
  }

  if (surface === 'portal') {
    if (checkingAuth) {
      return (
        <div className="min-h-screen bg-[#FAF7F2] flex items-center justify-center text-sm text-[#5C5450]">
          Verifying staff session...
        </div>
      );
    }
    if (!employee) {
      return (
        <StaffLoginView
          onAuthenticated={(emp) => setEmployee(emp)}
          onBackPublic={openPublic}
        />
      );
    }
    return (
      <StaffPortal
        employee={employee}
        onSignedOut={() => setEmployee(null)}
        onViewPublic={openPublic}
      />
    );
  }

  return <PublicWebsite onOpenStaffPortal={openPortal} />;
}
