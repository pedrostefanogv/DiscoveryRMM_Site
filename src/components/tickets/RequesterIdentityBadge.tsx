import { memo } from "react";
import { Badge, Icon } from "@/components/ui";

export interface RequesterIdentityBadgeProps {
  requesterClientUserId?: string | null;
  requesterUserId?: string | null;
  requesterAuthMethod?: string | null;
  agentId?: string | null;
  requesterName?: string | null;
  showName?: boolean;
  className?: string;
}

export const RequesterIdentityBadge = memo(function RequesterIdentityBadge({
  requesterClientUserId,
  requesterUserId,
  requesterAuthMethod,
  agentId,
  requesterName,
  showName = false,
  className = "",
}: RequesterIdentityBadgeProps) {
  const normalizedMethod = requesterAuthMethod?.trim().toLowerCase() ?? "";
  const hasClientIdentity = Boolean(requesterClientUserId || normalizedMethod);
  const isMachineOrigin = Boolean(agentId) && !hasClientIdentity && !requesterUserId;

  if (!hasClientIdentity && !isMachineOrigin) {
    return null;
  }

  let color: "success" | "warning" | "primary" | "slate" = "primary";
  let icon: "verified_user" | "shield" | "account_circle" | "devices" = "account_circle";
  let label = "Portal do Cliente";

  if (normalizedMethod === "oidc" || normalizedMethod === "saml2") {
    color = "success";
    icon = "verified_user";
    label = "Verificado via SSO";
  } else if (normalizedMethod === "ad_agent_asserted") {
    color = "warning";
    icon = "shield";
    label = "Identificado via AD (Agente)";
  } else if (isMachineOrigin) {
    color = "slate";
    icon = "devices";
    label = "Via Máquina";
  }

  return (
    <span className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {showName && requesterName && (
        <span className="text-sm text-foreground">{requesterName}</span>
      )}
      <Badge color={color}>
        <Icon name={icon} className="mr-1 h-3 w-3" />
        {label}
      </Badge>
    </span>
  );
});
