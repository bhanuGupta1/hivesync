import { NavLink, Outlet } from 'react-router';
import { useUser } from '../auth/AuthContext';
import { HexagonIcon } from '../ui/icons';
import { navFor } from './navigation';
import { useData, useSyncSummary } from '../data/DataProvider';
import { SyncBar } from './SyncBar';
import './shell.css';

/** Header, sync bar and role navigation around every signed-in page. */
export function AppShell() {
  const user = useUser();
  const summary = useSyncSummary();
  const { syncNow } = useData();
  const items = navFor(user.role);

  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="shell-header">
        <div className="shell-brand">
          <HexagonIcon size={28} className="shell-mark" />
          <span>HiveSync</span>
        </div>
        <div className="shell-user">
          <span className="shell-user-name">{user.name}</span>
          <span className="meta">{user.businessName}</span>
        </div>
      </header>
      <SyncBar summary={summary} onSyncNow={() => void syncNow()} />

      <nav className="shell-nav" aria-label="Main">
        <ul role="list">
          {items.map(({ to, label, icon: Icon }) => (
            <li key={to}>
              <NavLink to={to} end={to === '/'} className="shell-nav-link">
                <Icon size={26} />
                <span>{label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <main className="shell-main" id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
