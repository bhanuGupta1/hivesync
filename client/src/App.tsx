import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { AppShell } from './app/AppShell';
import { useAuth } from './auth/AuthContext';
import { DataProvider } from './data/DataProvider';
import { SignInPage } from './auth/SignInPage';
import { NoticeDetailPage } from './notices/NoticeDetailPage';
import { NoticeFormPage } from './notices/NoticeFormPage';
import { NoticesPage } from './notices/NoticesPage';
import { EmptyState } from './pages/EmptyState';
import { HomePage } from './pages/HomePage';
import { OnboardingPage } from './pages/OnboardingPage';
import { SettingsPage } from './pages/SettingsPage';
import { HivesPage } from './placements/HivesPage';
import { OrchardsPage } from './placements/OrchardsPage';
import { PlacementDetailPage } from './placements/PlacementDetailPage';
import { PlacementFormPage } from './placements/PlacementFormPage';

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
      <Route
        element={
          <DataProvider key={state.user.id}>
            <AppShell />
          </DataProvider>
        }
      >
        <Route index element={<HomePage />} />
        {beekeeper ? (
          <Route path="hives">
            <Route index element={<HivesPage />} />
            <Route path="new" element={<PlacementFormPage />} />
            <Route path=":id" element={<PlacementDetailPage />} />
            <Route path=":id/edit" element={<PlacementFormPage />} />
          </Route>
        ) : (
          <Route path="orchards" element={<OrchardsPage />} />
        )}
        <Route path="notices">
          <Route index element={<NoticesPage />} />
          {!beekeeper && <Route path="new" element={<NoticeFormPage />} />}
          <Route path=":id" element={<NoticeDetailPage />} />
          {!beekeeper && <Route path=":id/edit" element={<NoticeFormPage />} />}
        </Route>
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
