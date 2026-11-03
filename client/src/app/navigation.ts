import type { Role } from '@hivesync/shared';
import type { ComponentType } from 'react';
import { DropletIcon, HiveIcon, HomeIcon, OrchardIcon, SettingsIcon } from '../ui/icons';

export interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<{ size?: number }>;
}

/** The four destinations per role from DESIGN.md, in bottom-bar order. */
export function navFor(role: Role): NavItem[] {
  const home = { to: '/', label: 'Home', icon: HomeIcon };
  const notices = { to: '/notices', label: 'Notices', icon: DropletIcon };
  const settings = { to: '/settings', label: 'Settings', icon: SettingsIcon };
  return role === 'beekeeper'
    ? [home, { to: '/hives', label: 'Hives', icon: HiveIcon }, notices, settings]
    : [home, { to: '/orchards', label: 'Orchards', icon: OrchardIcon }, notices, settings];
}
