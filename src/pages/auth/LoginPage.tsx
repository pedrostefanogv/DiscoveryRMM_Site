import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLocation, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";

import { ApiError, authApi, type CaptchaConfigResponse } from "@/api";
import { Icon, Button, Card, CardHeader, Input } from "@/components/ui";
import { useAuth } from "@/auth/AuthContext";
import { resolveLoginErrorMessage } from "@/auth/errorMessages";
import { KeepSignedInCheckbox } from "@/components/auth/KeepSignedInCheckbox";
import { TurnstileWidget } from "@/components/auth/TurnstileWidget";

const loginSchema = z.object({
  loginOrEmail: z.string().trim().min(1, "Informe seu login ou e-mail."),
  password: z.string().min(1, "Informe sua senha."),
});

type LoginFormValues = z.infer<typeof loginSchema>;

function routeForStage(stage: string, redirectTo: string) {
  switch (stage) {
    case "authenticated":
      return redirectTo;
    case "first-access":
      return "/auth/first-access";
    case "mfa-register-begin":
      return "/auth/mfa/register";
    case "mfa-assert-begin":
      return "/auth/mfa";
    default:
      return "/auth/login";
  }
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [captchaConfig, setCaptchaConfig] = useState<CaptchaConfigResponse>({ enabled: false });
  const [captchaConfigLoading, setCaptchaConfigLoading] = useState(true);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetSignal, setCaptchaResetSignal] = useState(0);
  const [captchaWidgetError, setCaptchaWidgetError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    authApi
      .getCaptchaConfig()
      .then((config) => {
        if (!cancelled && config) {
          setCaptchaConfig(config);
        }
      })
      .catch(() => {
        // Se o endpoint falhar ou estiver indisponível, o backend continua como fonte autoritativa no POST /login.
      })
      .finally(() => {
        if (!cancelled) {
          setCaptchaConfigLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      loginOrEmail: "",
      password: "",
    },
  });

  const redirectTo = useMemo(() => {
    // Prioridade: 1) state.from (RequireAuth) 2) sessionStorage (preservado entre recargas MFA)
    const fromState = (location.state as { from?: { pathname: string; search?: string } })?.from;
    if (fromState?.pathname) {
      const full = fromState.pathname + (fromState.search ?? "");
      sessionStorage.setItem("discovery.auth.redirectTo", full);
      return full;
    }
    return sessionStorage.getItem("discovery.auth.redirectTo") ?? "/";
  }, [location.state]);

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitError(null);

    if (captchaConfig.enabled && !captchaToken) {
      const msg = captchaWidgetError ?? "Complete a verificação de segurança (CAPTCHA) antes de entrar.";
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    try {
      const nextStage = await login(
        captchaConfig.enabled
          ? { ...values, captchaToken: captchaToken ?? undefined }
          : values,
      );
      const target = routeForStage(nextStage, redirectTo);
      if (nextStage === "authenticated") {
        sessionStorage.removeItem("discovery.auth.redirectTo");
      }
      navigate(target, { replace: true });
    } catch (error) {
      if (captchaConfig.enabled) {
        setCaptchaToken(null);
        setCaptchaResetSignal((prev) => prev + 1);
      } else if (error instanceof ApiError && error.status === 403) {
        authApi
          .getCaptchaConfig()
          .then((config) => {
            if (config) {
              setCaptchaConfig(config);
            }
          })
          .catch(() => {});
      }
      // Só repassa mensagens controladas do servidor (credenciais inválidas,
      // conta bloqueada, MFA etc.). Erros 5xx/falha de rede usam um texto
      // genérico — não expõe gateway/proxy/banco ao usuário.
      const message = resolveLoginErrorMessage(error);
      setSubmitError(message);
      toast.error(message);
    }
  };

  return (
    <Card className="bg-surface/80 shadow-2xl backdrop-blur-xl" padding>
      <CardHeader
        title="Entrar"
        subtitle="Use seu login ou e-mail e conclua o fluxo de segurança exigido."
      />

      <form className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
        <Input
          label="Login ou e-mail"
          autoComplete="username webauthn"
          placeholder="admin ou admin@empresa.com"
          error={errors.loginOrEmail?.message}
          {...register("loginOrEmail")}
        />

        <Input
          label="Senha"
          type="password"
          autoComplete="current-password"
          placeholder="Sua senha"
          error={errors.password?.message}
          {...register("password")}
        />

        {submitError && (
          <div className="flex items-start gap-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-red-800 dark:text-red-100">
            <Icon name="warning" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
            <span>{submitError}</span>
          </div>
        )}

        <KeepSignedInCheckbox disabled={isSubmitting} />

        {captchaConfig.enabled && captchaConfig.siteKey && (
          <div className="space-y-2">
            <TurnstileWidget
              siteKey={captchaConfig.siteKey}
              action="login"
              resetSignal={captchaResetSignal}
              onToken={setCaptchaToken}
              onError={setCaptchaWidgetError}
            />
            {captchaWidgetError && (
              <p className="text-center text-xs text-danger">{captchaWidgetError}</p>
            )}
          </div>
        )}

        <div className="rounded-xl border border-border bg-surface-light p-4 text-sm text-muted space-y-2">
          <div className="flex items-start gap-3">
            <Icon name="person" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>Caso não seja possível acessar o sistema, revise suas credenciais e consulte o administrador.</span>
          </div>
          <div className="flex items-start gap-3">
            <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
            <span>Quando necessário, o login seguirá automaticamente para a configuração da autenticação em duas etapas.</span>
          </div>
        </div>

        <Button type="submit" className="w-full" size="lg" loading={isSubmitting} disabled={captchaConfigLoading}>
          <Icon name="arrow_forward" className="h-4 w-4" /> Entrar
        </Button>
      </form>
    </Card>
  );
}