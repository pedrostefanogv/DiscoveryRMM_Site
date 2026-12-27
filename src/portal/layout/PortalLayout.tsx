import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { Badge, Button, Icon } from "@/components/ui";
import { ThemeToggle } from "@/components/auth/ThemeToggle";
import { useTheme } from "@/theme/ThemeContext";
import { usePortalAuth } from "@/portal/auth/PortalAuthContext";

const NAV_ITEMS = [
  { to: "/portal/tickets", label: "Meus Chamados", icon: "confirmation_number" as const, end: true },
  { to: "/portal/tickets/new", label: "Novo Chamado", icon: "add" as const, end: true },
  { to: "/portal/knowledge", label: "Base de Conhecimento", icon: "menu_book" as const, end: false },
  { to: "/portal/approvals", label: "Aprovações", icon: "verified_user" as const, end: false },
];

export function PortalLayout() {
  const navigate = useNavigate();
  const { branding, mode } = useTheme();
  const { clientUser, logout } = usePortalAuth();
  const [logoError, setLogoError] = useState(false);

  const appName = branding?.applicationName || "Discovery Portal";
  const selectedLogo =
    mode === "dark"
      ? branding?.logoDarkUrl || branding?.logoUrl || null
      : branding?.logoLightUrl || branding?.logoUrl || null;

  useEffect(() => {
    setLogoError(false);
  }, [selectedLogo]);

  const handleLogout = async () => {
    await logout();
    navigate("/portal/login", { replace: true });
  };

  return (
    <div className="app-shell relative flex min-h-dvh flex-col text-foreground">
      <div className="app-grid-bg" aria-hidden="true" />

      <header className="sticky top-0 z-20 border-b border-border bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-6">
            <NavLink to="/portal/tickets" className="flex min-w-0 items-center gap-2.5">
              <img
                src={!logoError && selectedLogo ? selectedLogo : "/icon.ico"}
                alt={appName}
                onError={() => setLogoError(true)}
                className="h-7 w-7 shrink-0 rounded-lg object-contain"
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-foreground">{appName}</p>
                <p className="truncate text-[11px] text-muted">Portal do Cliente</p>
              </div>
            </NavLink>

            <nav aria-label="Navegação do portal" className="hidden items-center gap-1 md:flex">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-primary/15 text-primary"
                        : "text-muted-foreground hover:bg-surface-light hover:text-foreground"
                    }`
                  }
                >
                  <Icon name={item.icon} className="h-4 w-4" />
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {clientUser && (
              <div className="hidden items-center gap-2 rounded-xl border border-border bg-surface-light px-3 py-1.5 sm:flex">
                <Icon name="account_circle" className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0 text-right">
                  <p className="max-w-[160px] truncate text-xs font-semibold text-foreground">
                    {clientUser.fullName || clientUser.email}
                  </p>
                  <p className="max-w-[160px] truncate text-[11px] text-muted">
                    {clientUser.email}
                  </p>
                </div>
                <Badge color="success" className="ml-1">
                  Verificado via SSO
                </Badge>
              </div>
            )}
            <ThemeToggle />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void handleLogout()}
              aria-label="Sair do portal"
              title="Sair"
            >
              <Icon name="logout" className="h-4 w-4" />
              <span className="hidden sm:inline">Sair</span>
            </Button>
          </div>
        </div>

        {/* Navegação móvel */}
        <nav
          aria-label="Navegação móvel do portal"
          className="flex items-center gap-1 overflow-x-auto border-t border-border px-4 py-2 md:hidden"
        >
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-primary/15 text-primary"
                    : "text-muted-foreground hover:bg-surface-light hover:text-foreground"
                }`
              }
            >
              <Icon name={item.icon} className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
