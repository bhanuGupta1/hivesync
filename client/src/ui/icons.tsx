import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

/** Decorative by default; pass `aria-label` (and role="img") when an icon carries meaning on its own. */
function Icon({ size = 24, children, ...rest }: IconProps & { children: React.ReactNode }) {
  const labelled = rest['aria-label'] !== undefined;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={labelled ? undefined : true}
      role={labelled ? 'img' : undefined}
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Honeycomb hexagon: the logo mark and empty states. */
export const HexagonIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 2.5 20.2 7.25v9.5L12 21.5l-8.2-4.75v-9.5Z" />
  </Icon>
);

/** Stacked hive boxes: placements. */
export const HiveIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4" y="4" width="16" height="5" rx="1" />
    <rect x="4" y="10" width="16" height="5" rx="1" />
    <rect x="4" y="16" width="16" height="4" rx="1" />
    <path d="M10 18h4" />
  </Icon>
);

/** Droplet: spray notices. */
export const DropletIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z" />
  </Icon>
);

/** House: the Home tab and home-screen install. */
export const HomeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="m3 11 9-7 9 7" />
    <path d="M5 10v10h14V10" />
    <path d="M10 20v-5h4v5" />
  </Icon>
);

/** Tree: orchards. */
export const OrchardIcon = (p: IconProps) => (
