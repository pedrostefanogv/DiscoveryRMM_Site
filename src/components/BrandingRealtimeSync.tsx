import { useEffect } from "react";
import { getNatsService } from "@/api/nats";
import { useAuth } from "@/auth/AuthContext";
import { realtimeConfig } from "@/config/realtime";
import { getPublicBranding } from "@/services/configurationApi";
import { useTheme, type BrandingConfig } from "@/theme/ThemeContext";

const BRANDING_UPDATED_SUBJECT = "public.branding.updated";

function extractBrandingPatch(event: unknown): Partial<BrandingConfig> | null {
  if (!event || typeof event !== "object" || Array.isArray(event)) {
    return null;
  }
  const obj = event as Record<string, unknown>;
  const candidate =
    obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)
      ? (obj.data as Record<string, unknown>)
      : obj;

  if (
    "applicationName" in candidate ||
    "primaryColor" in candidate ||
    "secondaryColor" in candidate ||
    "logoUrl" in candidate ||
    "logoLightUrl" in candidate ||
    "logoDarkUrl" in candidate ||
    "faviconUrl" in candidate
  ) {
    return candidate as Partial<BrandingConfig>;
  }
  return null;
}

export function BrandingRealtimeSync() {
  const { isAuthenticated } = useAuth();
  const { updateBranding } = useTheme();

  useEffect(() => {
    if (!isAuthenticated || !realtimeConfig.useNats || !realtimeConfig.natsEnabled) {
      return;
    }

    let cancelled = false;
    const nats = getNatsService();
    const handler = (event: unknown) => {
      if (cancelled) return;
      const patch = extractBrandingPatch(event);
      if (patch) {
        updateBranding(patch);
        return;
      }
      void getPublicBranding()
        .then((remote) => {
          if (!cancelled && remote && typeof remote === "object") {
            updateBranding(remote as Partial<BrandingConfig>);
          }
        })
        .catch(() => {
          // Best-effort: mantém o estado atual se falhar.
        });
    };

    void nats.subscribe(BRANDING_UPDATED_SUBJECT, handler, { connectIfNeeded: false });

    return () => {
      cancelled = true;
      nats.unsubscribe(BRANDING_UPDATED_SUBJECT, handler);
    };
  }, [isAuthenticated, updateBranding]);

  return null;
}
