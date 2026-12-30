import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";

import { ApiError, authApi } from "@/api";
import { useAuth } from "@/auth/AuthContext";
import { isTemporaryTokenExpired } from "@/auth/jwtExpiry";
import {
  describeWebAuthnError,
  ensureWebAuthnSupport,
  parseRegistrationOptions,
  serializeRegistrationCredential,
} from "@/auth/webauthn";
import { Icon, Button, Card, CardHeader, Input } from "@/components/ui";

function resolveRoleMfaRequirement(roleMfaRequirement: string | undefined) {
  if (roleMfaRequirement === "Totp") return "Totp";
  if (roleMfaRequirement === "Fido2") return "Fido2";
  return "Fido2";
}

export default function MfaRegistrationPage() {
  const navigate = useNavigate();
  const { session, clearTemporarySession, setTemporaryStage } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [keyName, setKeyName] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [totpSetupData, setTotpSetupData] = useState<{
    secretBase32: string;
    qrCodeUri: string;
    message: string;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);

  const token = session.temporaryMfaToken ?? session.accessToken;
  const roleMfaRequirement = resolveRoleMfaRequirement(
    session.loginResponse?.roleMfaRequirement ??
      session.loginResponse?.RoleMfaRequirement,
  );
  const isTotpFlow = roleMfaRequirement === "Totp";

  const finishEnrollment = () => {
    if (session.temporaryMfaToken) {
      clearTemporarySession();
      toast.success("MFA registrado. Faça login novamente para concluir a autenticação.");
      navigate("/auth/login", { replace: true });
      return;
    }

    const target = sessionStorage.getItem("discovery.auth.redirectTo") ?? "/";
    navigate(target, { replace: true });
  };

  const onSubmit = async () => {
    if (!token || isTemporaryTokenExpired(token)) {
      clearTemporarySession();
      toast.error(
        "Seu token temporário de MFA expirou. Faça login novamente para continuar o cadastro.",
      );
      navigate("/auth/login", { replace: true });
      return;
    }

    const trimmedKeyName = keyName.trim();
    if (trimmedKeyName.length < 2 || trimmedKeyName.length > 80) {
      const message = "Informe um nome entre 2 e 80 caracteres.";
      setError(message);
      toast.error(message);
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      if (isTotpFlow) {
        if (!totpSetupData) {
          setTemporaryStage("mfa-register-begin");
          const begin = await authApi.beginRegistrationTotp(token);
          setTotpSetupData(begin);
          toast.success(begin.message);
          return;
        }

        const sanitizedCode = verificationCode.replace(/\D/g, "");
        if (sanitizedCode.length < 6) {
          const message = "Informe o código de verificação TOTP com 6 dígitos.";
          setError(message);
          toast.error(message);
          return;
        }

        setTemporaryStage("mfa-register-complete");
        const result = await authApi.completeRegistrationTotp(token, {
          secretBase32: totpSetupData.secretBase32,
          verificationCode: sanitizedCode,
          keyName: trimmedKeyName,
        });

        toast.success(result.message);

        if (result.backupCodes.length > 0) {
          // Exibidos uma única vez: a tela passa a mostrar os códigos antes de concluir.
          setBackupCodes(result.backupCodes);
          return;
        }
      } else {
        ensureWebAuthnSupport();
        setTemporaryStage("mfa-register-begin");

        const begin = await authApi.beginRegistrationFido2(token);
        const credential = await navigator.credentials.create({
          publicKey: parseRegistrationOptions(begin.options),
        });

        if (!(credential instanceof PublicKeyCredential)) {
          throw new Error("O navegador não retornou uma credencial válida.");
        }

        setTemporaryStage("mfa-register-complete");
        const result = await authApi.completeRegistrationFido2(token, {
          keyName: trimmedKeyName,
          attestationResponseJson: JSON.stringify(
            serializeRegistrationCredential(credential),
          ),
        });

        toast.success(result.message);
      }

      finishEnrollment();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        clearTemporarySession();
        setTemporaryStage("anonymous");
        toast.error(
          "Seu token temporário de MFA não é mais válido. Faça login novamente para emitir um novo token de configuração.",
        );
        navigate("/auth/login", { replace: true });
        return;
      }

      if (caught instanceof ApiError && caught.status === 403) {
        const message = "Seu perfil exige outro metodo de MFA. Faça login novamente e siga o fluxo correspondente.";
        setError(message);
        toast.error(message);
        return;
      }

      const message =
        isTotpFlow && caught instanceof ApiError
          ? caught.message
          : describeWebAuthnError(caught);
      setError(message);
      toast.error(message);
      setTemporaryStage("mfa-register-begin");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (backupCodes.length > 0) {
    return (
      <Card className="border-border bg-surface/80 shadow-2xl backdrop-blur" padding>
        <CardHeader
          title="Guarde seus códigos de backup"
          subtitle="Cada código serve uma única vez para entrar caso você perca o autenticador."
        />
        <div className="grid grid-cols-2 gap-2 font-mono text-sm">
          {backupCodes.map((code) => (
            <span key={code} className="rounded-lg border border-border bg-surface-light px-3 py-2 text-center">
              {code}
            </span>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted">
          Estes códigos não serão exibidos novamente. Guarde-os em local seguro.
        </p>
        <Button className="mt-4 w-full" size="lg" onClick={finishEnrollment}>
          Já salvei os códigos, continuar
        </Button>
      </Card>
    );
  }

  return (
    <Card className="border-border bg-surface/80 shadow-2xl backdrop-blur" padding>
      <CardHeader
        title={isTotpFlow ? "Registrar OTP" : "Registrar chave FIDO2"}
        subtitle={
          isTotpFlow
            ? "Configure o autenticador OTP para concluir o onboarding inicial de MFA."
            : "Esta etapa conclui o onboarding inicial do MFA obrigatorio no backend."
        }
      />

      <form
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void onSubmit();
        }}
      >
        <Input
          label={isTotpFlow ? "Nome do autenticador" : "Nome da chave"}
          placeholder="Ex: Chave de segurança Yubikey"
          value={keyName}
          onChange={(event) => setKeyName(event.target.value)}
        />

        {isTotpFlow && totpSetupData && (
          <>
            <div className="rounded-2xl border border-border bg-surface-light p-4 text-sm text-foreground">
              <p className="font-medium text-foreground">Escaneie o QR Code no autenticador:</p>
              <div className="my-3 flex justify-center">
                <div className="rounded-xl bg-white p-3 shadow-sm">
                  <QRCodeSVG value={totpSetupData.qrCodeUri} size={180} level="M" />
                </div>
              </div>
              <p className="mt-2 break-all text-xs text-muted-foreground">{totpSetupData.qrCodeUri}</p>
              <p className="mt-3 text-xs text-muted">{totpSetupData.message}</p>
            </div>
            <Input
              label="Código de verificação"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              placeholder="123456"
              value={verificationCode}
              onChange={(event) => {
                const sanitized = event.target.value.replace(/\D/g, "").slice(0, 8);
                setVerificationCode(sanitized);
              }}
            />
          </>
        )}

        <div className="rounded-2xl border border-border bg-surface-light p-4 text-sm text-muted-foreground">
          <div className="flex items-start gap-3">
            {isTotpFlow ? (
              <Icon name="gpp_maybe" className="mt-0.5 h-4 w-4 text-primary" />
            ) : (
              <Icon name="laptop_mac" className="mt-0.5 h-4 w-4 text-primary" />
            )}
            {isTotpFlow
              ? "Escaneie o QR code (ou use o URI), gere o código e confirme para finalizar o cadastro OTP."
              : "Use um nome amigavel para distinguir passkeys, chaves fisicas e autenticadores de plataforma."}
          </div>
          <div className="mt-3 flex items-start gap-3">
            <Icon name="key" className="mt-0.5 h-4 w-4 text-accent" />
            Informe um nome amigavel para a chave, que será exibido no painel de gerenciamento de MFA.
          </div>
        </div>

        {error && (
          <div className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-red-800 dark:text-red-100">
            {error}
          </div>
        )}

        <Button type="submit" className="w-full" size="lg" loading={isSubmitting}>
          <Icon name="add_moderator" className="h-4 w-4" />
          {isTotpFlow
            ? totpSetupData
              ? " Confirmar OTP"
              : "Iniciar configuração OTP"
            : " Registrar chave"}
        </Button>
      </form>
    </Card>
  );
}