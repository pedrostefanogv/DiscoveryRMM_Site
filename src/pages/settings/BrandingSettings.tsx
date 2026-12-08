import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import {
  Button,
  Card,
  CardHeader,
  ErrorDisplay,
  Icon,
  Input,
  Loading,
  PageHeader,
} from "@/components/ui";
import { ApiError } from "@/api";
import type {
  BrandingAssetSlot,
  BrandingSettings as ApiBrandingSettings,
  ServerConfiguration,
} from "@/api/types";
import { statusSurface } from "@/components/configuration";
import {
  configurationQueryKeys,
  usePatchServerConfig,
  useServerConfig,
} from "@/hooks/useConfigurationApi";
import {
  deleteBrandingAsset,
  parseBrandingSettings,
  uploadBrandingAsset,
} from "@/services/configurationApi";
import { contrastRatio, darken, normalizeHex } from "@/theme/color";
import {
  BRANDING_MAX_LENGTHS,
  hasControlChars,
  isValidBrandingEmail,
  sanitizeBrandingAssetUrl,
  sanitizeExternalHttpUrl,
  useTheme,
  type BrandingConfig,
  type ThemeMode,
} from "@/theme/ThemeContext";

interface BrandingForm {
  applicationName: string;
  logoUrl: string;
  logoLightUrl: string;
  logoDarkUrl: string;
  faviconUrl: string;
  primaryColor: string;
  secondaryColor: string;
  sidebarColor: string;
  headerColor: string;
  companyName: string;
  companyWebsite: string;
  supportEmail: string;
  loginSubtitle: string;
  loginFooterText: string;
  showLoginFeatureCards: boolean;
}

const DEFAULTS: BrandingForm = {
  applicationName: "Discovery",
  logoUrl: "",
  logoLightUrl: "",
  logoDarkUrl: "",
  faviconUrl: "",
  primaryColor: "#6366f1",
  secondaryColor: "#ec4899",
  sidebarColor: "",
  headerColor: "",
  companyName: "",
  companyWebsite: "",
  supportEmail: "",
  loginSubtitle: "",
  loginFooterText: "",
  showLoginFeatureCards: true,
};

interface PalettePreset {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  sidebarColor: string;
  headerColor: string;
}

const PALETTE_PRESETS: PalettePreset[] = [
  {
    id: "discovery",
    name: "Discovery Padrão",
    primaryColor: "#6366f1",
    secondaryColor: "#ec4899",
    sidebarColor: "",
    headerColor: "",
  },
  {
    id: "ocean",
    name: "Oceano Corporativo",
    primaryColor: "#2563eb",
    secondaryColor: "#0891b2",
    sidebarColor: "#091526",
    headerColor: "#0f213a",
  },
  {
    id: "emerald",
    name: "Esmeralda Tech",
    primaryColor: "#059669",
    secondaryColor: "#0d9488",
    sidebarColor: "#071a15",
    headerColor: "#0d2922",
  },
  {
    id: "amber",
    name: "Âmbar Executivo",
    primaryColor: "#d97706",
    secondaryColor: "#dc2626",
    sidebarColor: "#171109",
    headerColor: "#241b0f",
  },
  {
    id: "slate",
    name: "Grafite Neutro",
    primaryColor: "#4f46e5",
    secondaryColor: "#7c3aed",
    sidebarColor: "#0f172a",
    headerColor: "#1e293b",
  },
];

interface AssetSlotConfig {
  slot: BrandingAssetSlot;
  field: "logoLightUrl" | "logoDarkUrl" | "faviconUrl";
  title: string;
  description: string;
  accept: string;
  maxBytes: number;
  maxLabel: string;
  surfaceClass: string;
}

const ASSET_SLOTS: AssetSlotConfig[] = [
  {
    slot: "logo-light",
    field: "logoLightUrl",
    title: "Logo Tema Claro",
    description: "PNG, JPEG ou WebP. Usado no tema claro, e-mails e relatórios.",
    accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp",
    maxBytes: 1024 * 1024,
    maxLabel: "1 MiB",
    surfaceClass: "bg-slate-50 border-slate-200 text-slate-700",
  },
  {
    slot: "logo-dark",
    field: "logoDarkUrl",
    title: "Logo Tema Escuro",
    description: "PNG, JPEG ou WebP. Usado na barra lateral e telas no modo escuro.",
    accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp",
    maxBytes: 1024 * 1024,
    maxLabel: "1 MiB",
    surfaceClass: "bg-slate-950 border-slate-800 text-slate-300",
  },
  {
    slot: "favicon",
    field: "faviconUrl",
    title: "Favicon",
    description: "PNG, JPEG, WebP ou ICO. Ícone exibido na aba do navegador.",
    accept: "image/png,image/jpeg,image/webp,image/x-icon,image/vnd.microsoft.icon,.png,.jpg,.jpeg,.webp,.ico",
    maxBytes: 256 * 1024,
    maxLabel: "256 KiB",
    surfaceClass: "bg-surface-light border-border text-muted-foreground",
  },
];

function toForm(value: ReturnType<typeof parseBrandingSettings>): BrandingForm {
  return {
    applicationName: value?.applicationName ?? DEFAULTS.applicationName,
    logoUrl: value?.logoUrl ?? "",
    logoLightUrl: value?.logoLightUrl ?? "",
    logoDarkUrl: value?.logoDarkUrl ?? "",
    faviconUrl: value?.faviconUrl ?? "",
    primaryColor: value?.primaryColor ?? DEFAULTS.primaryColor,
    secondaryColor: value?.secondaryColor ?? DEFAULTS.secondaryColor,
    sidebarColor: value?.sidebarColor ?? "",
    headerColor: value?.headerColor ?? "",
    companyName: value?.companyName ?? "",
    companyWebsite: value?.companyWebsite ?? "",
    supportEmail: value?.supportEmail ?? "",
    loginSubtitle: value?.loginSubtitle ?? "",
    loginFooterText: value?.loginFooterText ?? "",
    showLoginFeatureCards: value?.showLoginFeatureCards ?? DEFAULTS.showLoginFeatureCards,
  };
}

function sanitizePreviewText(value: string, maxLength: number): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength || hasControlChars(trimmed)) {
    return null;
  }
  return trimmed;
}

function formToThemePatch(form: BrandingForm): Partial<BrandingConfig> {
  const primaryHex = normalizeHex(form.primaryColor) ?? DEFAULTS.primaryColor;
  const secondaryHex = normalizeHex(form.secondaryColor) ?? DEFAULTS.secondaryColor;
  const sidebarHex = form.sidebarColor.trim() ? normalizeHex(form.sidebarColor) : null;
  const headerHex = form.headerColor.trim() ? normalizeHex(form.headerColor) : null;

  return {
    applicationName:
      sanitizePreviewText(form.applicationName, BRANDING_MAX_LENGTHS.applicationName) ??
      DEFAULTS.applicationName,
    logoUrl: sanitizeBrandingAssetUrl(form.logoUrl),
    logoLightUrl: sanitizeBrandingAssetUrl(form.logoLightUrl),
    logoDarkUrl: sanitizeBrandingAssetUrl(form.logoDarkUrl),
    faviconUrl: sanitizeBrandingAssetUrl(form.faviconUrl),
    primaryColor: primaryHex,
    secondaryColor: secondaryHex,
    sidebarColor: sidebarHex,
    headerColor: headerHex,
    companyName: sanitizePreviewText(form.companyName, BRANDING_MAX_LENGTHS.companyName),
    companyWebsite: sanitizeExternalHttpUrl(form.companyWebsite, BRANDING_MAX_LENGTHS.companyWebsite),
    supportEmail: isValidBrandingEmail(form.supportEmail) ? form.supportEmail.trim() : null,
    loginSubtitle: sanitizePreviewText(form.loginSubtitle, BRANDING_MAX_LENGTHS.loginSubtitle),
    loginFooterText: sanitizePreviewText(form.loginFooterText, BRANDING_MAX_LENGTHS.loginFooterText),
    showLoginFeatureCards: form.showLoginFeatureCards,
  };
}

function validateRequiredText(value: string, label: string, maxLength: number): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return `Informe ${label}.`;
  if (hasControlChars(trimmed)) return `${label} contém caracteres de controle inválidos.`;
  if (trimmed.length > maxLength) return `${label} não pode exceder ${maxLength} caracteres.`;
  return undefined;
}

function validateOptionalText(value: string, label: string, maxLength: number): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (hasControlChars(trimmed)) return `${label} contém caracteres de controle inválidos.`;
  if (trimmed.length > maxLength) return `${label} não pode exceder ${maxLength} caracteres.`;
  return undefined;
}

function validateAssetUrlField(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > BRANDING_MAX_LENGTHS.assetUrl) {
    return `URL não pode exceder ${BRANDING_MAX_LENGTHS.assetUrl} caracteres.`;
  }
  return sanitizeBrandingAssetUrl(trimmed)
    ? undefined
    : "URL inválida. Use https://, http:// ou caminho /api/v1/public/branding/assets/...";
}

function validateWebsiteField(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > BRANDING_MAX_LENGTHS.companyWebsite) {
    return `URL não pode exceder ${BRANDING_MAX_LENGTHS.companyWebsite} caracteres.`;
  }
  return sanitizeExternalHttpUrl(trimmed, BRANDING_MAX_LENGTHS.companyWebsite)
    ? undefined
    : "URL inválida. Use https:// ou http:// válido.";
}

function validateEmailField(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > BRANDING_MAX_LENGTHS.supportEmail) {
    return `E-mail não pode exceder ${BRANDING_MAX_LENGTHS.supportEmail} caracteres.`;
  }
  return isValidBrandingEmail(trimmed) ? undefined : "Informe um endereço de e-mail válido.";
}

function validateOptionalHex(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return normalizeHex(trimmed) ? undefined : "Hex inválido. Use #RGB ou #RRGGBB.";
}

function validateRequiredHex(value: string): string | undefined {
  return normalizeHex(value) ? undefined : "Hex inválido. Use #RGB ou #RRGGBB.";
}

function hexToRgba(hex: string, alpha: number): string {
  const norm = normalizeHex(hex) ?? "#6366f1";
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function BrandingSettings() {
  const queryClient = useQueryClient();
  const serverQuery = useServerConfig();
  const patchMutation = usePatchServerConfig();
  const { mode, updateBranding } = useTheme();

  const [form, setForm] = useState<BrandingForm>(DEFAULTS);
  const [dirty, setDirty] = useState(false);
  const [loadedFromServer, setLoadedFromServer] = useState(false);
  const [persistedBranding, setPersistedBranding] = useState<ApiBrandingSettings | null>(null);
  const [previewMode, setPreviewMode] = useState<ThemeMode>(mode);
  const [slotBusy, setSlotBusy] = useState<Partial<Record<BrandingAssetSlot, boolean>>>({});
  const [slotDragOver, setSlotDragOver] = useState<Partial<Record<BrandingAssetSlot, boolean>>>({});
  const [previewErrors, setPreviewErrors] = useState<Record<string, boolean>>({});

  const hasServerData = Boolean(serverQuery.data);
  const serverJson = serverQuery.data?.brandingSettingsJson;
  const serverBranding = useMemo(
    () => parseBrandingSettings(serverJson),
    [serverJson],
  );

  useEffect(() => {
    if (!hasServerData) return;
    setPersistedBranding(serverBranding);
    if (!loadedFromServer) {
      setForm(toForm(serverBranding));
      setLoadedFromServer(true);
    }
  }, [hasServerData, serverBranding, loadedFromServer]);

  // Mantém o tema local (preview imediato) alinhado ao formulário enquanto editado.
  useEffect(() => {
    if (!loadedFromServer) return;
    updateBranding(formToThemePatch(form));
  }, [form, loadedFromServer, updateBranding]);

  // Restaura o branding persistido caso o usuário saia da página sem salvar.
  const dirtyRef = useRef(dirty);
  const persistedBrandingRef = useRef(persistedBranding);
  dirtyRef.current = dirty;
  persistedBrandingRef.current = persistedBranding;

  useEffect(() => {
    return () => {
      if (!dirtyRef.current) return;
      const persisted = toForm(persistedBrandingRef.current);
      updateBranding(formToThemePatch(persisted));
    };
  }, [updateBranding]);

  const set = <K extends keyof BrandingForm>(key: K, value: BrandingForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };

  const applicationNameError = validateRequiredText(
    form.applicationName,
    "o nome da aplicação",
    BRANDING_MAX_LENGTHS.applicationName,
  );
  const companyNameError = validateOptionalText(
    form.companyName,
    "Empresa",
    BRANDING_MAX_LENGTHS.companyName,
  );
  const companyWebsiteError = validateWebsiteField(form.companyWebsite);
  const supportEmailError = validateEmailField(form.supportEmail);
  const logoLightError = validateAssetUrlField(form.logoLightUrl);
  const logoDarkError = validateAssetUrlField(form.logoDarkUrl);
  const faviconError = validateAssetUrlField(form.faviconUrl);
  const legacyLogoError = validateAssetUrlField(form.logoUrl);
  const loginSubtitleError = validateOptionalText(
    form.loginSubtitle,
    "Subtítulo do login",
    BRANDING_MAX_LENGTHS.loginSubtitle,
  );
  const loginFooterError = validateOptionalText(
    form.loginFooterText,
    "Rodapé do login",
    BRANDING_MAX_LENGTHS.loginFooterText,
  );

  const primaryError = validateRequiredHex(form.primaryColor);
  const secondaryError = validateRequiredHex(form.secondaryColor);
  const sidebarError = validateOptionalHex(form.sidebarColor);
  const headerError = validateOptionalHex(form.headerColor);
  const hasColorError = Boolean(primaryError || secondaryError || sidebarError || headerError);
  const hasValidationError = Boolean(
    hasColorError ||
      applicationNameError ||
      companyNameError ||
      companyWebsiteError ||
      supportEmailError ||
      logoLightError ||
      logoDarkError ||
      faviconError ||
      legacyLogoError ||
      loginSubtitleError ||
      loginFooterError,
  );

  const assetErrors: Record<"logoLightUrl" | "logoDarkUrl" | "faviconUrl", string | undefined> = {
    logoLightUrl: logoLightError,
    logoDarkUrl: logoDarkError,
    faviconUrl: faviconError,
  };

  const syncPersistedBranding = (nextSettings: ApiBrandingSettings) => {
    setPersistedBranding(nextSettings);
    queryClient.setQueryData<ServerConfiguration | undefined>(
      configurationQueryKeys.server,
      (prev) =>
        prev
          ? { ...prev, brandingSettingsJson: JSON.stringify(nextSettings) }
          : prev,
    );
    queryClient.invalidateQueries({ queryKey: configurationQueryKeys.server });
  };

  const isDefault =
    form.applicationName === DEFAULTS.applicationName &&
    form.logoUrl === DEFAULTS.logoUrl &&
    form.logoLightUrl === DEFAULTS.logoLightUrl &&
    form.logoDarkUrl === DEFAULTS.logoDarkUrl &&
    form.faviconUrl === DEFAULTS.faviconUrl &&
    form.primaryColor === DEFAULTS.primaryColor &&
    form.secondaryColor === DEFAULTS.secondaryColor &&
    form.sidebarColor === DEFAULTS.sidebarColor &&
    form.headerColor === DEFAULTS.headerColor &&
    form.companyName === DEFAULTS.companyName &&
    form.companyWebsite === DEFAULTS.companyWebsite &&
    form.supportEmail === DEFAULTS.supportEmail &&
    form.loginSubtitle === DEFAULTS.loginSubtitle &&
    form.loginFooterText === DEFAULTS.loginFooterText &&
    form.showLoginFeatureCards === DEFAULTS.showLoginFeatureCards;

  const handleSave = async () => {
    if (hasValidationError) {
      toast.error("Corrija os campos inválidos antes de salvar.");
      return;
    }

    const trimmedAppName = form.applicationName.trim();
    const payload: ApiBrandingSettings = {
      applicationName: trimmedAppName,
      logoUrl: form.logoUrl.trim() || null,
      logoLightUrl: form.logoLightUrl.trim() || null,
      logoDarkUrl: form.logoDarkUrl.trim() || null,
      faviconUrl: form.faviconUrl.trim() || null,
      primaryColor: normalizeHex(form.primaryColor) ?? DEFAULTS.primaryColor,
      secondaryColor: normalizeHex(form.secondaryColor) ?? DEFAULTS.secondaryColor,
      sidebarColor: form.sidebarColor.trim() ? normalizeHex(form.sidebarColor) : null,
      headerColor: form.headerColor.trim() ? normalizeHex(form.headerColor) : null,
      companyName: form.companyName.trim() || null,
      companyWebsite: form.companyWebsite.trim() || null,
      supportEmail: form.supportEmail.trim() || null,
      loginSubtitle: form.loginSubtitle.trim() || null,
      loginFooterText: form.loginFooterText.trim() || null,
      showLoginFeatureCards: form.showLoginFeatureCards,
    };

    try {
      await patchMutation.mutateAsync({ brandingSettingsJson: JSON.stringify(payload) });
      setForm(toForm(payload));
      setDirty(false);
      syncPersistedBranding(payload);
      updateBranding(formToThemePatch(toForm(payload)));
      toast.success("Branding salvo no servidor.");
    } catch (error) {
      toast.error(readApiError(error));
    }
  };

  const handleDiscard = () => {
    const persisted = toForm(persistedBranding);
    setForm(persisted);
    setDirty(false);
    setPreviewErrors({});
    updateBranding(formToThemePatch(persisted));
  };

  const handleReset = () => {
    setForm(DEFAULTS);
    setDirty(true);
    setPreviewErrors({});
  };

  const handleApplyPreset = (preset: PalettePreset) => {
    setForm((current) => ({
      ...current,
      primaryColor: preset.primaryColor,
      secondaryColor: preset.secondaryColor,
      sidebarColor: preset.sidebarColor,
      headerColor: preset.headerColor,
    }));
    setDirty(true);
  };

  const handleAssetUpload = async (config: AssetSlotConfig, file: File) => {
    const lowerName = file.name.toLowerCase();
    if (file.type === "image/svg+xml" || lowerName.endsWith(".svg")) {
      toast.error("SVG não é permitido por segurança. Use PNG, JPEG ou WebP.");
      return;
    }
    if (file.size <= 0) {
      toast.error("O arquivo selecionado está vazio.");
      return;
    }
    if (file.size > config.maxBytes) {
      toast.error(`Arquivo excede o limite de ${config.maxLabel} para ${config.title}.`);
      return;
    }

    setSlotBusy((prev) => ({ ...prev, [config.slot]: true }));
    try {
      const result = await uploadBrandingAsset(config.slot, file);
      const nextUrl = result.settings?.[config.field] ?? result.url ?? "";
      const nextPersisted: ApiBrandingSettings = {
        ...(persistedBranding ?? {}),
        ...(result.settings ?? {}),
        [config.field]: nextUrl || null,
      };
      setForm((current) => ({
        ...current,
        [config.field]: nextUrl || "",
      }));
      setPreviewErrors((prev) => ({ ...prev, [config.field]: false }));
      syncPersistedBranding(nextPersisted);
      toast.success(`${config.title} atualizado.`);
    } catch (error) {
      toast.error(readApiError(error));
    } finally {
      setSlotBusy((prev) => ({ ...prev, [config.slot]: false }));
    }
  };

  const handleAssetRemove = async (config: AssetSlotConfig) => {
    setSlotBusy((prev) => ({ ...prev, [config.slot]: true }));
    try {
      const result = await deleteBrandingAsset(config.slot);
      const nextPersisted: ApiBrandingSettings = {
        ...(persistedBranding ?? {}),
        ...(result?.settings ?? {}),
        [config.field]: null,
      };
      setForm((current) => ({
        ...current,
        [config.field]: "",
      }));
      setPreviewErrors((prev) => ({ ...prev, [config.field]: false }));
      syncPersistedBranding(nextPersisted);
      toast.success(`${config.title} removido.`);
    } catch (error) {
      toast.error(readApiError(error));
    } finally {
      setSlotBusy((prev) => ({ ...prev, [config.slot]: false }));
    }
  };

  // Cálculos de contraste WCAG em tempo real
  const validPrimary = normalizeHex(form.primaryColor) ?? DEFAULTS.primaryColor;
  const validSecondary = normalizeHex(form.secondaryColor) ?? DEFAULTS.secondaryColor;
  const lightPrimary = darken(validPrimary, 0.18);
  const darkPrimaryContrast = contrastRatio(validPrimary, "#ffffff");
  const lightPrimaryContrast = contrastRatio(lightPrimary, "#ffffff");
  const secondaryContrast = contrastRatio(validSecondary, "#ffffff");
  const hasContrastWarning = darkPrimaryContrast < 4.5 || lightPrimaryContrast < 4.5;

  // Dados para a prévia interativa local
  const previewSidebarBg =
    previewMode === "dark"
      ? normalizeHex(form.sidebarColor) ?? "#0b1220"
      : "#ffffff";
  const previewHeaderBg =
    previewMode === "dark"
      ? normalizeHex(form.headerColor) ?? "#121b2e"
      : "#ffffff";
  const previewPrimary = previewMode === "dark" ? validPrimary : lightPrimary;
  const previewAccent = previewMode === "dark" ? validSecondary : darken(validSecondary, 0.18);
  const previewLogoUrl =
    sanitizeBrandingAssetUrl(
      previewMode === "dark"
        ? form.logoDarkUrl.trim() || form.logoUrl.trim()
        : form.logoLightUrl.trim() || form.logoUrl.trim(),
    ) ?? "";
  const previewAppName = form.applicationName.trim() || DEFAULTS.applicationName;
  const previewSubtitle =
    form.loginSubtitle.trim() || "Sessão segura · autenticação corporativa unificada";

  if (serverQuery.isLoading) {
    return <Loading message="Carregando branding do servidor..." />;
  }

  if (serverQuery.isError) {
    return <ErrorDisplay message={readApiError(serverQuery.error)} onRetry={serverQuery.refetch} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Branding"
          description="Identidade visual global aplicada no Painel Web, Portal Público, E-mails, Relatórios e Agente Desktop."
          breadcrumb={
            <Link to="/settings" className="transition-colors hover:text-foreground">
              Configurações
            </Link>
          }
        />
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-3 py-1 text-xs ${
              dirty ? statusSurface.warning : statusSurface.neutral
            }`}
          >
            {dirty ? "Alterações não salvas" : "Sem alterações pendentes"}
          </span>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleDiscard}
            disabled={!dirty || patchMutation.isPending}
          >
            <Icon name="undo" className="h-3.5 w-3.5" />
            Descartar alterações
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={handleReset}
            disabled={isDefault || patchMutation.isPending}
          >
            <Icon name="restart_alt" className="h-3.5 w-3.5" />
            Restaurar padrão
          </Button>
          <Button
            size="sm"
            onClick={handleSave}
            loading={patchMutation.isPending}
            disabled={!dirty || hasValidationError}
          >
            <Icon name="save" className="h-3.5 w-3.5" />
            Salvar
          </Button>
        </div>
      </div>

      {/* Identidade e Organização */}
      <Card>
        <CardHeader
          title="Identidade e Organização"
          subtitle="Nome da plataforma e dados institucionais exibidos no painel, e-mails, relatórios e agentes"
        />
        <div className="grid gap-6 sm:grid-cols-2">
          <Input
            label="Nome da aplicação"
            maxLength={BRANDING_MAX_LENGTHS.applicationName}
            value={form.applicationName}
            error={applicationNameError}
            onChange={(event) => set("applicationName", event.target.value)}
          />
          <Input
            label="Empresa"
            maxLength={BRANDING_MAX_LENGTHS.companyName}
            placeholder="Ex.: Sua Empresa Tecnologia"
            value={form.companyName}
            error={companyNameError}
            onChange={(event) => set("companyName", event.target.value)}
          />
          <Input
            label="Site da empresa"
            maxLength={BRANDING_MAX_LENGTHS.companyWebsite}
            placeholder="https://..."
            value={form.companyWebsite}
            error={companyWebsiteError}
            onChange={(event) => set("companyWebsite", event.target.value)}
          />
          <Input
            label="E-mail de suporte"
            type="email"
            maxLength={BRANDING_MAX_LENGTHS.supportEmail}
            placeholder="suporte@suaempresa.com"
            value={form.supportEmail}
            error={supportEmailError}
            onChange={(event) => set("supportEmail", event.target.value)}
          />
        </div>
      </Card>

      {/* Ativos Visuais */}
      <Card>
        <CardHeader
          title="Ativos Visuais"
          subtitle="Envie logos específicos por tema e favicon (armazenamento gerenciado) ou informe uma URL externa"
        />
        <div className="grid gap-6 lg:grid-cols-3">
          {ASSET_SLOTS.map((config) => {
            const urlValue = form[config.field];
            const isBusy = Boolean(slotBusy[config.slot]);
            const isDragOver = Boolean(slotDragOver[config.slot]);
            const hasLoadError = Boolean(previewErrors[config.field]);

            return (
              <AssetSlotCard
                key={config.slot}
                config={config}
                urlValue={urlValue}
                urlError={assetErrors[config.field]}
                busy={isBusy}
                dragOver={isDragOver}
                loadError={hasLoadError}
                onDragStateChange={(over) =>
                  setSlotDragOver((prev) => ({ ...prev, [config.slot]: over }))
                }
                onUpload={(file) => void handleAssetUpload(config, file)}
                onRemove={() => void handleAssetRemove(config)}
                onUrlChange={(next) => {
                  setPreviewErrors((prev) => ({ ...prev, [config.field]: false }));
                  set(config.field, next);
                }}
                onPreviewError={() =>
                  setPreviewErrors((prev) => ({ ...prev, [config.field]: true }))
                }
              />
            );
          })}
        </div>

        <div className="mt-6 border-t border-border pt-4">
          <Input
            label="Logo único legado (fallback opcional)"
            maxLength={BRANDING_MAX_LENGTHS.assetUrl}
            placeholder="https://... (usado quando logo claro/escuro não estiver definido)"
            value={form.logoUrl}
            error={legacyLogoError}
            onChange={(event) => set("logoUrl", event.target.value)}
            hint="Mantido para compatibilidade com configurações anteriores; logos claro e escuro têm prioridade."
          />
        </div>
      </Card>

      {/* Cores e Acessibilidade */}
      <Card>
        <CardHeader
          title="Cores e Acessibilidade"
          subtitle="Paleta global, superfícies escuras e verificação de contraste WCAG"
        />

        <div className="space-y-6">
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted-foreground">
              Presets de paleta
            </p>
            <div className="flex flex-wrap gap-2">
              {PALETTE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleApplyPreset(preset)}
                  className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface-light px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:bg-surface-hover"
                >
                  <span
                    className="h-3 w-3 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.primaryColor }}
                    aria-hidden="true"
                  />
                  <span
                    className="h-3 w-3 rounded-full border border-white/20"
                    style={{ backgroundColor: preset.secondaryColor }}
                    aria-hidden="true"
                  />
                  <span>{preset.name}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <ColorPicker
              label="Cor primária"
              value={form.primaryColor}
              fallbackHex={DEFAULTS.primaryColor}
              error={primaryError}
              onChange={(value) => set("primaryColor", value)}
            />
            <ColorPicker
              label="Cor de destaque"
              value={form.secondaryColor}
              fallbackHex={DEFAULTS.secondaryColor}
              error={secondaryError}
              onChange={(value) => set("secondaryColor", value)}
            />
            <ColorPicker
              label="Cor da Sidebar (modo escuro)"
              value={form.sidebarColor}
              fallbackHex="#0b1220"
              placeholder="#0b1220 (padrão)"
              error={sidebarError}
              allowClear
              onChange={(value) => set("sidebarColor", value)}
            />
            <ColorPicker
              label="Cor do Header (modo escuro)"
              value={form.headerColor}
              fallbackHex="#121b2e"
              placeholder="#121b2e (padrão)"
              error={headerError}
              allowClear
              onChange={(value) => set("headerColor", value)}
            />
          </div>

          {/* Alerta de Contraste WCAG em tempo real */}
          <div
            role="status"
            className={`rounded-xl border p-4 text-xs ${
              hasContrastWarning
                ? "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                : "border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold">
                <Icon
                  name={hasContrastWarning ? "warning" : "verified"}
                  className="h-4 w-4 shrink-0"
                />
                <span>
                  {hasContrastWarning
                    ? "Alerta de contraste WCAG AA: texto branco sobre a cor primária está abaixo de 4.5:1."
                    : "Contraste WCAG AA adequado para texto branco sobre botões primários."}
                </span>
              </div>
              <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                <span>Escuro: {darkPrimaryContrast.toFixed(2)}:1</span>
                <span>Claro (ajustada): {lightPrimaryContrast.toFixed(2)}:1</span>
                <span>Destaque: {secondaryContrast.toFixed(2)}:1</span>
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Tela de Login */}
      <Card>
        <CardHeader
          title="Tela de Login"
          subtitle="Personalize a mensagem de boas-vindas, rodapé e cards informativos na autenticação"
        />
        <div className="space-y-4">
          <div className="grid gap-6 sm:grid-cols-2">
            <Input
              label="Subtítulo / mensagem de boas-vindas"
              maxLength={BRANDING_MAX_LENGTHS.loginSubtitle}
              placeholder="Sessão segura · autenticação corporativa unificada"
              value={form.loginSubtitle}
              error={loginSubtitleError}
              onChange={(event) => set("loginSubtitle", event.target.value)}
            />
            <Input
              label="Texto de rodapé do login"
              maxLength={BRANDING_MAX_LENGTHS.loginFooterText}
              placeholder="Ex.: Portal gerenciado pela equipe de TI"
              value={form.loginFooterText}
              error={loginFooterError}
              onChange={(event) => set("loginFooterText", event.target.value)}
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-border bg-surface-light px-4 py-3">
            <div>
              <p className="text-sm font-medium text-foreground">
                Exibir cards informativos na tela de login
              </p>
              <p className="text-xs text-muted-foreground">
                Mostra os 4 cards de funcionalidades ao lado do formulário de acesso.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.showLoginFeatureCards}
              aria-label="Exibir cards informativos na tela de login"
              onClick={() => set("showLoginFeatureCards", !form.showLoginFeatureCards)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                form.showLoginFeatureCards
                  ? "border-primary bg-primary"
                  : "border-border bg-surface"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  form.showLoginFeatureCards ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>
        </div>
      </Card>

      {/* Preview ao vivo */}
      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <CardHeader
            title="Preview ao Vivo"
            subtitle="Pré-visualização interativa de sidebar, ações e tela de login nos modos claro e escuro"
          />
          <div
            className="inline-flex rounded-xl border border-border bg-surface-light p-1"
            role="group"
            aria-label="Tema da prévia"
          >
            <button
              type="button"
              onClick={() => setPreviewMode("light")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                previewMode === "light"
                  ? "bg-primary text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon name="light_mode" className="h-3.5 w-3.5" />
              Claro
            </button>
            <button
              type="button"
              onClick={() => setPreviewMode("dark")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                previewMode === "dark"
                  ? "bg-primary text-white"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon name="dark_mode" className="h-3.5 w-3.5" />
              Escuro
            </button>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Mini Shell: Sidebar + Header + Botões/Badges */}
          <div
            className={`overflow-hidden rounded-2xl border ${
              previewMode === "dark"
                ? "border-slate-800 bg-slate-950 text-slate-100"
                : "border-slate-200 bg-slate-50 text-slate-900"
            }`}
          >
            <div className="flex min-h-[240px]">
              <div
                className={`flex w-44 shrink-0 flex-col border-r p-3 ${
                  previewMode === "dark" ? "border-white/10" : "border-slate-200"
                }`}
                style={{ backgroundColor: previewSidebarBg }}
              >
                <div className="mb-4 flex items-center gap-2">
                  <PreviewLogoImg
                    src={previewLogoUrl}
                    alt={previewAppName}
                    className="h-6 w-6 rounded object-contain"
                  />
                  <span className="truncate text-sm font-bold">{previewAppName}</span>
                </div>
                <div className="space-y-1 text-xs">
                  <div
                    className="rounded-lg px-2.5 py-1.5 font-semibold text-white"
                    style={{ backgroundColor: previewPrimary }}
                  >
                    Dashboard
                  </div>
                  <div className="rounded-lg px-2.5 py-1.5 opacity-75">Agentes</div>
                  <div className="rounded-lg px-2.5 py-1.5 opacity-75">Chamados</div>
                  <div className="rounded-lg px-2.5 py-1.5 opacity-75">Configurações</div>
                </div>
              </div>

              <div className="flex flex-1 flex-col">
                <div
                  className={`flex h-11 items-center justify-between border-b px-4 text-xs ${
                    previewMode === "dark" ? "border-white/10" : "border-slate-200"
                  }`}
                  style={{ backgroundColor: previewHeaderBg }}
                >
                  <span className="font-medium">Painel Administrativo</span>
                  {form.companyName.trim() && (
                    <span className="truncate opacity-75">{form.companyName.trim()}</span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="inline-flex items-center rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                        style={{ backgroundColor: previewPrimary }}
                      >
                        Ação Primária
                      </span>
                      <span
                        className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-semibold text-white"
                        style={{ backgroundColor: previewAccent }}
                      >
                        Destaque
                      </span>
                    </div>
                    <p className="text-xs opacity-75">
                      Prévia do contraste em botões, badges e navegação ({previewMode === "dark" ? "escuro" : "claro"}).
                    </p>
                  </div>

                  {(form.supportEmail.trim() || form.companyWebsite.trim()) && (
                    <div className="mt-4 border-t border-current/10 pt-2 text-[11px] opacity-75">
                      {form.supportEmail.trim() && <span>{form.supportEmail.trim()}</span>}
                      {form.supportEmail.trim() && form.companyWebsite.trim() && <span> · </span>}
                      {form.companyWebsite.trim() && <span>{form.companyWebsite.trim()}</span>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Mini Login Preview */}
          <div
            className={`relative overflow-hidden rounded-2xl border p-5 ${
              previewMode === "dark"
                ? "border-slate-800 bg-[#050b16] text-slate-100"
                : "border-slate-200 bg-slate-50 text-slate-900"
            }`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: `radial-gradient(circle at top left, ${hexToRgba(validPrimary, previewMode === "light" ? 0.16 : 0.28)}, transparent 45%), radial-gradient(circle at bottom right, ${hexToRgba(validSecondary, previewMode === "light" ? 0.12 : 0.18)}, transparent 40%)`,
              }}
            />
            <div className="relative z-10 flex h-full flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-current/15 px-3 py-1 text-[11px]">
                  <PreviewLogoImg
                    src={previewLogoUrl}
                    alt={previewAppName}
                    className="h-4 w-4 rounded object-contain"
                  />
                  <span>{form.companyName.trim() || "Portal de operações de TI"}</span>
                </div>
                <h3 className="text-lg font-bold tracking-tight">{previewAppName}</h3>
                <p className="text-xs opacity-80">{previewSubtitle}</p>
              </div>

              {form.showLoginFeatureCards && (
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="rounded-lg border border-current/10 bg-current/5 p-2">
                    Monitoramento em tempo real
                  </div>
                  <div className="rounded-lg border border-current/10 bg-current/5 p-2">
                    Service desk e SLA
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-[11px] opacity-70">
                  {form.loginFooterText.trim() || " "}
                </span>
                <span
                  className="rounded-lg px-3 py-1 text-xs font-semibold text-white"
                  style={{ backgroundColor: previewPrimary }}
                >
                  Entrar
                </span>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function PreviewLogoImg({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  return (
    <img
      src={!failed && src ? src : "/icon.ico"}
      alt={alt}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

interface AssetSlotCardProps {
  config: AssetSlotConfig;
  urlValue: string;
  urlError?: string;
  busy: boolean;
  dragOver: boolean;
  loadError: boolean;
  onDragStateChange: (over: boolean) => void;
  onUpload: (file: File) => void;
  onRemove: () => void;
  onUrlChange: (value: string) => void;
  onPreviewError: () => void;
}

function AssetSlotCard({
  config,
  urlValue,
  urlError,
  busy,
  dragOver,
  loadError,
  onDragStateChange,
  onUpload,
  onRemove,
  onUrlChange,
  onPreviewError,
}: AssetSlotCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const safePreviewSrc = sanitizeBrandingAssetUrl(urlValue);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    onDragStateChange(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      onUpload(file);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-surface-light/60 p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">{config.title}</h3>
          <p className="text-xs text-muted-foreground">{config.description}</p>
        </div>
        <span className="shrink-0 rounded-md border border-border px-2 py-0.5 text-[11px] font-mono text-muted-foreground">
          máx. {config.maxLabel}
        </span>
      </div>

      {/* Preview box */}
      <div
        className={`flex h-24 items-center justify-center rounded-xl border p-3 ${config.surfaceClass}`}
      >
        {safePreviewSrc && !loadError ? (
          <img
            src={safePreviewSrc}
            alt={config.title}
            onError={onPreviewError}
            className="max-h-16 max-w-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center gap-1 text-center text-xs opacity-70">
            <Icon name={loadError ? "hide_image" : "image"} className="h-5 w-5" />
            <span>
              {loadError ? "Não foi possível carregar a imagem" : "Nenhum ativo definido"}
            </span>
          </div>
        )}
      </div>

      {/* Drag & drop upload */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          onDragStateChange(true);
        }}
        onDragLeave={() => onDragStateChange(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-3 text-center transition-colors ${
          dragOver
            ? "border-primary bg-primary/10"
            : "border-border hover:border-primary/50"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={config.accept}
          aria-label={`Enviar ${config.title}`}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              onUpload(file);
            }
            event.target.value = "";
          }}
        />
        <p className="text-xs text-muted-foreground">
          Arraste um arquivo aqui ou
        </p>
        <div className="mt-2 flex items-center justify-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            type="button"
            loading={busy}
            onClick={() => inputRef.current?.click()}
          >
            <Icon name="upload" className="h-3.5 w-3.5" />
            Enviar arquivo
          </Button>
          <Button
            size="sm"
            variant="ghost"
            type="button"
            disabled={busy || !urlValue.trim()}
            onClick={onRemove}
          >
            <Icon name="delete" className="h-3.5 w-3.5" />
            Remover
          </Button>
        </div>
      </div>

      <Input
        label={`URL externa (${config.title})`}
        maxLength={BRANDING_MAX_LENGTHS.assetUrl}
        placeholder="https://... ou /api/v1/public/branding/assets/..."
        value={urlValue}
        error={urlError}
        onChange={(event) => onUrlChange(event.target.value)}
      />
    </div>
  );
}

function readApiError(error: unknown): string {
  if (error instanceof ApiError) return `${error.status}: ${error.message}`;
  if (error instanceof Error) return error.message;
  return "Erro inesperado";
}

interface ColorPickerProps {
  label: string;
  value: string;
  fallbackHex: string;
  placeholder?: string;
  error?: string;
  allowClear?: boolean;
  onChange: (value: string) => void;
}

function ColorPicker({
  label,
  value,
  fallbackHex,
  placeholder,
  error,
  allowClear = false,
  onChange,
}: ColorPickerProps) {
  const pickerHex = normalizeHex(value) ?? fallbackHex;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-sm font-medium text-muted-foreground">{label}</label>
        {allowClear && value.trim() && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="text-xs font-medium text-muted hover:text-foreground"
          >
            Usar padrão
          </button>
        )}
      </div>
      <div className="flex items-center gap-3">
        <input
          type="color"
          aria-label={label}
          value={pickerHex}
          onChange={(event) => onChange(event.target.value)}
          className="h-10 w-14 shrink-0 cursor-pointer rounded border border-border bg-transparent"
        />
        <input
          type="text"
          aria-label={`${label} (hex)`}
          value={value}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          className={`w-full rounded-lg border bg-surface-light px-3 py-2 text-sm font-mono text-foreground outline-none focus:border-primary/50 ${
            error ? "border-danger/60" : "border-border"
          }`}
        />
      </div>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}
