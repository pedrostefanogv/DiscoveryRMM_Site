import { useEffect, useMemo, useState } from "react";
import { Outlet } from "react-router-dom";
import { useTheme } from "@/theme/ThemeContext";
import { normalizeHex } from "@/theme/color";
import { ThemeToggle } from "@/components/auth/ThemeToggle";
import { ParticlesBackground } from "@/components/ui/ParticlesBackground";

const authCardsOptions: string[][] = [
  [
    "Monitoramento de agentes e dispositivos em tempo real",
    "Dashboard operacional com alertas e status dos agentes",
    "Gestão centralizada de clientes, sites e agentes de TI",
  ],
  [
    "Tickets, alertas e SLA integrados ao service desk",
    "Gestão de tickets com SLA, fluxos e atribuições",
    "Abertura e acompanhamento de chamados com SLA e escalonamento",
  ],
  [
    "Automação de scripts e tarefas para toda a infraestrutura",
    "Scripts, tarefas agendadas e operações automatizadas",
    "Execução remota de scripts e automações por agente",
  ],
  [
    "Inventário de software, relatórios e tokens de deploy",
    "Relatórios, knowledge base e inventário unificados",
    "Gestão de identidade, permissões e trilha de auditoria",
  ],
];

function pickRandomOption(options: string[]) {
  return options[Math.floor(Math.random() * options.length)];
}

function hexToRgba(hex: string, alpha: number): string {
  const norm = normalizeHex(hex);
  if (!norm) return `rgba(99, 102, 241, ${alpha})`;
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function AuthLayout() {
  const { branding, mode } = useTheme();
  const authCards = useMemo(() => authCardsOptions.map(pickRandomOption), []);

  const appName = branding?.applicationName || "Discovery RMM";
  const selectedLogo =
    mode === "dark"
      ? branding?.logoDarkUrl || branding?.logoUrl || null
      : branding?.logoLightUrl || branding?.logoUrl || null;
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setLogoError(false);
  }, [selectedLogo]);

  // O gradiente de fundo fica ABAIXO das partículas (e mais discreto no tema
  // claro) para não "lavar" o efeito de constelação sobre a tela branca.
  const primaryHex = normalizeHex(branding?.primaryColor) ?? "#6366f1";
  const accentHex = normalizeHex(branding?.secondaryColor) ?? "#ec4899";
  const glowStyle = useMemo(() => {
    const primaryAlpha = mode === "light" ? 0.16 : 0.28;
    const accentAlpha = mode === "light" ? 0.12 : 0.18;
    return {
      backgroundImage: `radial-gradient(circle at top left, ${hexToRgba(primaryHex, primaryAlpha)}, transparent 42%), radial-gradient(circle at bottom right, ${hexToRgba(accentHex, accentAlpha)}, transparent 36%)`,
    };
  }, [primaryHex, accentHex, mode]);

  const subtitle =
    branding?.loginSubtitle || "Sessão segura · autenticação corporativa unificada";
  const showFeatureCards = branding?.showLoginFeatureCards !== false;

  return (
    <div className="relative min-h-dvh overflow-hidden bg-background text-foreground">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 z-0"
        style={glowStyle}
      />
      <div aria-hidden className="absolute inset-0 z-[1]">
        <ParticlesBackground />
      </div>

      {/* Theme toggle — fixed top-right */}
      <div className="absolute right-4 top-4 z-20">
        <ThemeToggle />
      </div>

      <div className="relative z-[2] mx-auto flex min-h-dvh w-full max-w-6xl flex-col justify-center gap-6 px-4 py-8 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:gap-10 lg:py-12">
        <div className="max-w-xl space-y-3 lg:space-y-6">
          <div className="inline-flex items-center gap-3 rounded-full border border-border bg-surface-light px-4 py-2 text-sm text-foreground">
            <img
              src={!logoError && selectedLogo ? selectedLogo : "/icon.ico"}
              alt={appName}
              onError={() => setLogoError(true)}
              className="h-5 w-5 rounded object-contain"
            />
            {branding?.companyName || "Portal de operações de TI"}
          </div>
          <div className="space-y-2 lg:space-y-4">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-5xl">
              {appName}
            </h1>
            <p className="max-w-lg text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7 lg:text-lg">
              {subtitle}
            </p>
          </div>
          {showFeatureCards && (
            <div className="hidden gap-3 text-sm text-muted-foreground sm:grid-cols-2 lg:grid">
              {authCards.map((cardText, index) => (
                <div key={index} className="rounded-2xl border border-border bg-surface-light/70 backdrop-blur-sm p-4">
                  {cardText}
                </div>
              ))}
            </div>
          )}
          {branding?.loginFooterText && (
            <p className="text-xs text-muted-foreground">
              {branding.loginFooterText}
            </p>
          )}
        </div>

        <div className="w-full max-w-lg">
          <Outlet />
        </div>
      </div>
    </div>
  );
}