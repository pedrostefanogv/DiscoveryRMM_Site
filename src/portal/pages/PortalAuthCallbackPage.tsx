import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Card, Icon, Loading } from "@/components/ui";
import { usePortalAuth } from "@/portal/auth/PortalAuthContext";
import { PortalApiError } from "@/portal/api/portalClient";

function extractCallbackParams(): { code: string | null; error: string | null } {
  if (typeof window === "undefined") {
    return { code: null, error: null };
  }

  const hash = window.location.hash.replace(/^#/, "");
  const hashParams = new URLSearchParams(hash);
  const searchParams = new URLSearchParams(window.location.search);

  const code = hashParams.get("code");
  const error =
    hashParams.get("error_description") ??
    hashParams.get("error") ??
    searchParams.get("error_description") ??
    searchParams.get("error");

  return { code, error };
}

export default function PortalAuthCallbackPage() {
  const navigate = useNavigate();
  const { completeExchange } = usePortalAuth();
  const startedRef = useRef(false);
  const exchangePromiseRef = useRef<Promise<unknown> | null>(null);
  const navigatedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!startedRef.current) {
      startedRef.current = true;

      const { code, error: callbackError } = extractCallbackParams();

      // Limpa o fragmento imediatamente para não reter o código em histórico/logs.
      if (typeof window !== "undefined" && window.location.hash) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
      }

      if (callbackError) {
        setError(`O provedor de identidade recusou a autenticação: ${callbackError}`);
        return;
      }

      if (!code) {
        setError("Código de autenticação ausente no retorno do provedor.");
        return;
      }

      exchangePromiseRef.current = completeExchange(code);
    }

    const promise = exchangePromiseRef.current;
    if (!promise) return;

    let active = true;
    void promise
      .then(() => {
        if (!active || navigatedRef.current) return;
        navigatedRef.current = true;
        navigate("/portal/tickets", { replace: true });
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof PortalApiError) {
          setError(err.message);
        } else if (err instanceof Error) {
          setError(err.message);
        } else {
          setError("Não foi possível concluir a troca do código de acesso.");
        }
      });

    return () => {
      active = false;
    };
  }, [completeExchange, navigate]);

  return (
    <div className="app-shell flex min-h-dvh items-center justify-center px-4 text-foreground">
      <div className="w-full max-w-md">
        <Card>
          {error ? (
            <div className="space-y-4 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-danger/10 text-danger">
                <Icon name="error" className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h1 className="text-lg font-semibold text-foreground">
                  Falha no login SSO
                </h1>
                <p className="text-sm text-muted">{error}</p>
              </div>
              <Button
                type="button"
                className="w-full"
                onClick={() => navigate("/portal/login", { replace: true })}
              >
                Voltar para o login do portal
              </Button>
            </div>
          ) : (
            <Loading message="Validando sessão SSO..." />
          )}
        </Card>
      </div>
    </div>
  );
}
