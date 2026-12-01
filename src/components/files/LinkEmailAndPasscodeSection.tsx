import type { FileLinkPasscodeMode } from "@/api/files";

interface LinkEmailAndPasscodeSectionProps {
  recipientEmail: string;
  onRecipientEmailChange: (value: string) => void;
  notifyByEmail: boolean;
  onNotifyByEmailChange: (value: boolean) => void;
  requirePasscode: boolean;
  onRequirePasscodeChange: (value: boolean) => void;
  passcodeMode: FileLinkPasscodeMode;
  onPasscodeModeChange: (value: FileLinkPasscodeMode) => void;
  passcode: string;
  onPasscodeChange: (value: string) => void;
  onGeneratePasscode: () => void;
  extraToggle?: React.ReactNode;
}

export function LinkEmailAndPasscodeSection({
  recipientEmail,
  onRecipientEmailChange,
  notifyByEmail,
  onNotifyByEmailChange,
  requirePasscode,
  onRequirePasscodeChange,
  passcodeMode,
  onPasscodeModeChange,
  passcode,
  onPasscodeChange,
  onGeneratePasscode,
  extraToggle,
}: LinkEmailAndPasscodeSectionProps) {
  const hasEmail = recipientEmail.trim().length > 0;

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-3">
      <div className="space-y-1">
        <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
          E-mail do destinatário (opcional)
        </label>
        <input
          type="email"
          value={recipientEmail}
          onChange={(e) => {
            const val = e.target.value;
            onRecipientEmailChange(val);
            if (val.trim() && !hasEmail && requirePasscode) {
              onPasscodeModeChange(1);
            }
            if (!val.trim() && notifyByEmail) {
              onNotifyByEmailChange(false);
            }
          }}
          placeholder="cliente@empresa.com.br"
          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
        />
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs">
        {extraToggle}
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={notifyByEmail}
            disabled={!hasEmail}
            onChange={(e) => onNotifyByEmailChange(e.target.checked)}
          />
          <span className={!hasEmail ? "text-slate-400" : ""}>
            Notificar destinatário por e-mail ao criar
          </span>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={requirePasscode}
            onChange={(e) => {
              const checked = e.target.checked;
              onRequirePasscodeChange(checked);
              if (checked) {
                onPasscodeModeChange(hasEmail ? 1 : 0);
              }
            }}
          />
          <span>Exigir contra-senha / código</span>
        </label>
      </div>

      {requirePasscode && (
        <div className="space-y-2 pt-1">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900 text-xs font-medium">
            <button
              type="button"
              onClick={() => onPasscodeModeChange(1)}
              className={`px-2.5 py-1.5 rounded-lg transition-colors ${
                passcodeMode === 1
                  ? "bg-white dark:bg-slate-800 shadow text-blue-600 dark:text-blue-400"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              OTP por e-mail (5 min)
            </button>
            <button
              type="button"
              onClick={() => onPasscodeModeChange(0)}
              className={`px-2.5 py-1.5 rounded-lg transition-colors ${
                passcodeMode === 0
                  ? "bg-white dark:bg-slate-800 shadow text-blue-600 dark:text-blue-400"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              Senha fixa
            </button>
          </div>

          {passcodeMode === 1 ? (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {hasEmail
                ? "Ao abrir o link, a pessoa informará o e-mail e receberá um código de 6 dígitos válido por 5 minutos."
                : "Informe o e-mail do destinatário acima para habilitar o envio do código temporário (OTP)."}
            </p>
          ) : (
            <div className="flex gap-2">
              <input
                type="text"
                value={passcode}
                onChange={(e) => onPasscodeChange(e.target.value)}
                placeholder="Digite o código/contra-senha"
                className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-mono"
                required
              />
              <button
                type="button"
                onClick={onGeneratePasscode}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium shrink-0"
              >
                Gerar
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
