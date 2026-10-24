import { Link } from 'react-router';
import { useUser } from '../auth/AuthContext';
import { ChevronRightIcon, DropletIcon, HiveIcon, OrchardIcon } from '../ui/icons';
import './home.css';

/** Role-specific landing page with links to the user's two areas. */
export function HomePage() {
  const user = useUser();
  const firstName = user.name.split(' ')[0];
  const links =
    user.role === 'beekeeper'
      ? [
          {
            to: '/hives',
            icon: HiveIcon,
            title: 'Hives',
            text: 'Your placements by orchard block',
          },
          {
            to: '/notices',
            icon: DropletIcon,
            title: 'Spray notices',
            text: 'Plans from your orchards to acknowledge',
          },
        ]
      : [
          {
            to: '/orchards',
            icon: OrchardIcon,
            title: 'Orchards',
            text: 'Hives placed on your blocks',
          },
          {
            to: '/notices',
            icon: DropletIcon,
            title: 'Spray notices',
            text: 'Draft, publish and track acknowledgements',
          },
        ];

  return (
    <div className="stack-lg">
      <div className="stack-sm">
        <h1>Kia ora, {firstName}</h1>
        <p className="meta">{user.businessName}</p>
      </div>
      <ul className="home-links" role="list">
        {links.map(({ to, icon: Icon, title, text }) => (
          <li key={to}>
            <Link to={to} className="home-link card">
              <span className="home-link-icon">
                <Icon size={28} />
              </span>
              <span className="home-link-text">
                <span className="home-link-title">{title}</span>
                <span className="meta">{text}</span>
              </span>
              <ChevronRightIcon />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
