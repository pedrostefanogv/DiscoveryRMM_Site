import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Badge, Button, Card, Icon, Input, Loading } from "@/components/ui";
import { ThemeToggle } from "@/components/auth/ThemeToggle";
import { useTheme } from "@/theme/ThemeContext";
import {
  portalAuthApi,
  type PortalDiscoverResponse,
  type PortalDiscoveredProvider,
} from "@/portal/api/portalAuth";
import { PortalApiError } from "@/portal/api/portalClient";

function submitSamlPostForm(
  ssoUrl: string,
  samlRequest: string,
  relayState?: string | null,
) {
  const form = document.createElement("form");
  form.method = "POST";
  form.action = ssoUrl;
  form.style.display = "none";

  const reqInput = document.createElement("input");
  reqInput.type = "hidden";
  reqInput.name = "SAMLRequest";
  reqInput.value = samlRequest;
  form.appendChild(reqInput);

  if (relayState) {
    const relayInput = document.createElement("input");
    relayInput.type = "hidden";
    relayInput.name = "RelayState";
    relayInput.value = relayState;
    form.appendChild(relayInput);
  }

  document.body.appendChild(form);
  form.submit();
  form.remove();
}

export default function PortalLoginPage() {
  const { slug } = useParams<{ slug?: string }>();
  const [searchParams] = useSearchParams();
  const { branding, mode } = useTheme();

  const [email, setEmail] = useState(() => searchParams.get("email") ?? "");
  const [discovered, setDiscovered] = useState<PortalDiscoverResponse | null>(null);
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [startingProviderId, setStartingProviderId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(() => {
    const err = searchParams.get("error");
    return err ? `Falha na autenticação: ${err}` : null;
  });

  const appName = branding?.applicationName || "Discovery Portal";
  const selectedLogo =
    mode === "dark"
      ? branding?.logoDarkUrl || branding?.logoUrl || null
      : branding?.logoLightUrl || branding?.logoUrl || null;

  const runDiscover = useCallback(
    async (opts: { slug?: string; email?: string }, silentIfMissing = false) => {
      setIsDiscovering(true);
      setErrorMessage(null);
      try {
        const res = await portalAuthApi.discover(opts);
        if (!res.portalEnabled) {
          setDiscovered(null);
          setErrorMessage("O portal web não está habilitado para esta organização.");
          return;
        }
        setDiscovered(res);
      } catch (err) {
        setDiscovered(null);
        if (!silentIfMissing) {
          if (err instanceof PortalApiError && err.status === 404) {
            setErrorMessage(
              "Nenhum portal SSO encontrado para o endereço ou domínio informado.",
            );
          } else if (err instanceof PortalApiError) {
            setErrorMessage(err.message);
          } else {
            setErrorMessage("Não foi possível consultar os provedores SSO.");
          }
        }
      } finally {
        setIsDiscovering(false);
      }
    },
    [],
  );

  // Tenta descoberta automática por slug (/portal/:slug/login) ou pelo hostname (custom/wildcard domain).
  useEffect(() => {
    if (slug) {
      void runDiscover({ slug }, false);
      return;
    }
    const initialEmail = searchParams.get("email");
    if (initialEmail) {
      void runDiscover({ email: initialEmail }, false);
      return;
    }
    // Tenta descoberta silenciosa por Host header (custom/wildcard domain)
    void runDiscover({}, true);
  }, [slug, searchParams, runDiscover]);

  const handleDiscoverSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setErrorMessage("Informe seu e-mail corporativo para continuar.");
      return;
    }
    void runDiscover({ email: trimmed, slug: slug || undefined }, false);
  };

  const handleStartSso = async (provider: PortalDiscoveredProvider) => {
    setStartingProviderId(provider.id);
    setErrorMessage(null);
    try {
      const response = await portalAuthApi.ssoStart({
        providerId: provider.id,
        returnOrigin: window.location.origin,
        loginHint: email.trim() || undefined,
      });

      if (
        response.providerType === "saml2" &&
        response.binding?.toUpperCase() === "HTTP-POST" &&
        response.ssoUrl &&
        response.samlRequest
      ) {
        submitSamlPostForm(response.ssoUrl, response.samlRequest, response.relayState);
        return;
      }

      const targetUrl = response.authorizeUrl ?? response.ssoUrl;
      if (!targetUrl) {
        throw new Error("O provedor não retornou uma URL de redirecionamento válida.");
      }

      window.location.assign(targetUrl);
    } catch (err) {
      setStartingProviderId(null);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Não foi possível iniciar o login com o provedor selecionado.",
      );
    }
  };

  return (
    <div className="app-shell relative flex min-h-dvh flex-col justify-center px-4 py-10 text-foreground">
      <div className="app-grid-bg" aria-hidden="true" />
      <div className="absolute right-4 top-4 z-20">
        <ThemeToggle />
      </div>

      <div className="relative z-10 mx-auto w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto inline-flex items-center gap-2.5 rounded-full border border-border bg-surface-light px-4 py-1.5 text-sm font-medium">
            <img
              src={selectedLogo || "/icon.ico"}
              alt={appName}
              className="h-5 w-5 rounded object-contain"
            />
            <span>{appName}</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            Portal de Atendimento
          </h1>
          <p className="text-sm text-muted">
            Entre com sua conta corporativa (SSO) para abrir e acompanhar chamados.
          </p>
        </div>

        <Card>
          {isDiscovering && !discovered ? (
            <Loading message="Identificando organização..." />
          ) : (
            <div className="space-y-5">
              {discovered && (
                <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wider text-muted">
                        Organização
                      </p>
                      <p className="text-sm font-semibold text-foreground">
                        {discovered.clientName}
                      </p>
                    </div>
                    <Badge color="primary">Portal SSO</Badge>
                  </div>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger"
                >
                  <Icon name="error" className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {(!discovered || discovered.providers.length === 0) && (
                <form onSubmit={handleDiscoverSubmit} className="space-y-4">
                  <Input
                    label="E-mail corporativo"
                    type="email"
                    autoComplete="email"
                    placeholder="voce@empresa.com.br"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    hint="Informe seu e-mail para localizar os provedores de acesso da sua empresa."
                  />
                  <Button type="submit" className="w-full" loading={isDiscovering}>
                    <Icon name="search" className="h-4 w-4" />
                    Continuar com e-mail corporativo
                  </Button>
                </form>
              )}

              {discovered && discovered.providers.length > 0 && (
                <div className="space-y-3">
                  <p className="text-xs font-medium uppercase tracking-wider text-muted">
                    Escolha o provedor de autenticação
                  </p>
                  <div className="space-y-2.5">
                    {discovered.providers.map((provider) => (
                      <Button
                        key={provider.id}
                        type="button"
                        variant={provider.isDefault ? "primary" : "secondary"}
                        className="w-full justify-between"
                        loading={startingProviderId === provider.id}
                        disabled={startingProviderId !== null}
                        onClick={() => void handleStartSso(provider)}
                      >
                        <span className="flex items-center gap-2">
                          <Icon name="verified_user" className="h-4 w-4" />
                          <span>Entrar com {provider.displayName}</span>
                        </span>
                        <Badge color="slate">
                          {provider.providerType === "saml2" ? "SAML 2.0" : "OIDC"}
                        </Badge>
                      </Button>
                    ))}
                  </div>

                  {!slug && (
                    <button
                      type="button"
                      onClick={() => {
                        setDiscovered(null);
                        setErrorMessage(null);
                      }}
                      className="block w-full pt-2 text-center text-xs text-muted hover:text-foreground hover:underline"
                    >
                      Usar outro e-mail ou organização
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>

        <p className="text-center text-xs text-muted">
          É técnico ou administrador?{" "}
          <Link to="/auth/login" className="font-medium text-primary hover:underline">
            Acessar console operacional
          </Link>
        </p>
      </div>
    </div>
  );
}
