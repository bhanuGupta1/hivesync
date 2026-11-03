import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { AppShell } from './app/AppShell';
import { useAuth } from './auth/AuthContext';
import { SignInPage } from './auth/SignInPage';
import { EmptyState } from './pages/EmptyState';
import { HomePage } from './pages/HomePage';
import { OnboardingPage } from './pages/OnboardingPage';
import { SettingsPage } from './pages/SettingsPage';

/** Decides what the person sees: sign-in, first-run onboarding, or the app for their role. */
export function AppRoutes() {
  const { state } = useAuth();

  if (state.status === 'loading') {
    return (
      <p className="visually-hidden" role="status">
        Loading HiveSync…
      </p>
    );
  }
  if (state.status === 'signedOut') return <SignInPage />;
  if (!state.user.onboardedAt) return <OnboardingPage />;

  const beekeeper = state.user.role === 'beekeeper';
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        {beekeeper ? (
          <Route
            path="hives"
            element={
              <EmptyState title="No placements yet">
                Your hive placements will appear here.
              </EmptyState>
            }
          />
        ) : (
          <Route
            path="orchards"
            element={
              <EmptyState title="No orchards yet">
                Your orchards and the hives on them will appear here.
              </EmptyState>
            }
          />
        )}
        <Route
          path="notices"
          element={
            <EmptyState title="No spray notices yet">Spray notices will appear here.</EmptyState>
          }
        />
        <Route path="settings" element={<SettingsPage />} />
        <Route
          path="*"
          element={
            <EmptyState
              title="Page not found"
              action={
                <Link to="/" className="btn btn-primary">
                  Go to Home
                </Link>
              }
            >
              That page doesn't exist in HiveSync.
            </EmptyState>
          }
        />
      </Route>
      <Route path="/index.html" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

/** The app with browser-history routing; AuthProvider wraps it in main.tsx. */
export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
