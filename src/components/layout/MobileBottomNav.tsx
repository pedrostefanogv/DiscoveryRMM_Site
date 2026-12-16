import { Link, useLocation } from 'react-router-dom';
import { Icon, type MaterialSymbolName } from '@/components/ui';
import { useAuthorization } from '@/auth/authorization';

interface MobileBottomNavProps {
  onOpenMenu: () => void;
  mobileMenuOpen: boolean;
}

interface BottomNavItem {
  id: string;
  to: string;
  label: string;
  icon: MaterialSymbolName;
  end?: boolean;
  anyOfPermissions?: string[];
}

const BOTTOM_NAV_ITEMS: BottomNavItem[] = [
  {
    id: 'dashboard',
    to: '/',
    label: 'Início',
    icon: 'dashboard',
    end: true,
  },
  {
    id: 'agents',
    to: '/agents',
    label: 'Agentes',
    icon: 'desktop_windows',
    anyOfPermissions: ['agents.*', 'agents.view', 'admin.*'],
  },
  {
    id: 'tickets',
    to: '/tickets',
    label: 'Chamados',
    icon: 'confirmation_number',
    end: true,
    anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'],
  },
  {
    id: 'service-board',
    to: '/service-board',
    label: 'Fila',
    icon: 'checklist',
    anyOfPermissions: ['tickets.*', 'tickets.view', 'admin.*'],
  },
];

function isPathActive(pathname: string, item: BottomNavItem): boolean {
  if (item.end) return pathname === item.to;
  return pathname === item.to || pathname.startsWith(`${item.to}/`);
}

export function MobileBottomNav({ onOpenMenu, mobileMenuOpen }: MobileBottomNavProps) {
  const { pathname } = useLocation();
  const { hasAnyPermission } = useAuthorization();

  const visibleItems = BOTTOM_NAV_ITEMS.filter(
    (item) => !item.anyOfPermissions || hasAnyPermission(item.anyOfPermissions),
  );

  return (
    <nav
      aria-label="Navegação rápida"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-header/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
    >
      <ul className="flex items-stretch justify-around px-1">
        {visibleItems.map((item) => {
          const active = isPathActive(pathname, item);
          return (
            <li key={item.id} className="min-w-0 flex-1">
              <Link
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                  active
                    ? 'text-primary'
                    : 'text-muted hover:text-foreground'
                }`}
              >
                <Icon name={item.icon} className="h-5 w-5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-expanded={mobileMenuOpen}
            aria-controls="main-sidebar"
            className="flex min-h-12 w-full flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium text-muted transition-colors hover:text-foreground"
          >
            <Icon name="menu" className="h-5 w-5 shrink-0" />
            <span className="truncate">Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}
