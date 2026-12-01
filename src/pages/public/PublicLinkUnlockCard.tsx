import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { Icon } from "@/components/ui/Icon";
import type { FileLinkPasscodeMode } from "@/api/files";
import type { RequestLinkOtpResponse } from "@/api/publicDownloads";

interface PublicLinkUnlockCardProps {
  passcodeMode?: FileLinkPasscodeMode;
  submitLabel: string;
  staticHeading: string;
  onRequestOtp: (email: string) => Promise<RequestLinkOtpResponse>;
  onVerify: (passcode: string, email?: string) => Promise<{
    valid: boolean;
    sessionToken?: string | null;
    error?: string | null;
  }>;
  onUnlocked: (sessionToken: string) => void;
}

export function PublicLinkUnlockCard({
  passcodeMode = 0,
  submitLabel,
  staticHeading,
  onRequestOtp,
  onVerify,
  onUnlocked,
}: PublicLinkUnlockCardProps) {
  const [email, setEmail] = useState("");
  const [passcode, setPasscode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [otpExpiresIn, setOtpExpiresIn] = useState(300);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const id = window.setInterval(() => {
      setResendSeconds((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendSeconds]);

  const handleSendOtp = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      toast.error("Informe seu e-mail.");
      return;
    }
    setRequestingOtp(true);
    try {
      const res = await onRequestOtp(trimmedEmail);
      if (res.sent) {
        setOtpSent(true);
        setResendSeconds(res.resendAfterSeconds || 60);
        setOtpExpiresIn(res.expiresInSeconds || 300);
        toast.success(res.message || "Código enviado! Verifique seu e-mail (validade de 5 minutos).");
      } else {
        if (res.resendAfterSeconds > 0) setResendSeconds(res.resendAfterSeconds);
        toast.error(res.error || "Não foi possível enviar o código.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao solicitar código por e-mail.");
    } finally {
      setRequestingOtp(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) return;
    setVerifying(true);
    try {
      const res = await onVerify(passcode.trim(), passcodeMode === 1 ? email.trim() : undefined);
      if (res.valid && res.sessionToken) {
        onUnlocked(res.sessionToken);
      } else {
        toast.error(res.error || (passcodeMode === 1 ? "Código inválido ou expirado." : "Contra-senha inválida."));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha na validação.");
    } finally {
      setVerifying(false);
    }
  };

  if (passcodeMode === 1) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Icon name="lock" size={18} className="text-blue-600" />
          <span>Verificação por código no e-mail</span>
        </div>

        {!otpSent ? (
          <form onSubmit={handleSendOtp} className="space-y-3">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Informe o e-mail vinculado a este link. Enviaremos um código temporário válido por 5 minutos.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu.email@empresa.com.br"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                required
                autoFocus
              />
              <button
                type="submit"
                disabled={requestingOtp || !email.trim()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium shrink-0"
              >
                {requestingOtp ? "Enviando..." : "Enviar código"}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>
                Código enviado para <strong className="text-slate-700 dark:text-slate-200">{email.trim()}</strong>{" "}
                (válido por {Math.round(otpExpiresIn / 60)} min).
              </span>
              <button
                type="button"
                onClick={() => {
                  setOtpSent(false);
                  setPasscode("");
                }}
                className="text-blue-600 hover:underline shrink-0"
              >
                Trocar e-mail
              </button>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value.replace(/\D+/g, ""))}
                placeholder="Código de 6 dígitos"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-500"
                autoFocus
              />
              <button
                type="submit"
                disabled={verifying || passcode.trim().length < 6}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium shrink-0"
              >
                {verifying ? "Validando..." : submitLabel}
              </button>
            </div>
            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={resendSeconds > 0 || requestingOtp}
                onClick={() => handleSendOtp()}
                className="text-xs text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                {resendSeconds > 0 ? `Reenviar código em ${resendSeconds}s` : "Reenviar código"}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleVerify}
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <Icon name="lock" size={18} className="text-blue-600" />
        <span>{staticHeading}</span>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          placeholder="Digite a contra-senha / código..."
          className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          autoFocus
        />
        <button
          type="submit"
          disabled={verifying || !passcode.trim()}
          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium"
        >
          {verifying ? "Validando..." : submitLabel}
        </button>
      </div>
    </form>
  );
}
