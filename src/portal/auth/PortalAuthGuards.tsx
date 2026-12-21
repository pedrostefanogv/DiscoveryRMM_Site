import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Loading } from "@/components/ui";
import { usePortalAuth } from "./PortalAuthContext";

export function RequirePortalAuth() {
  const location = useLocation();
  const { isAuthenticated, isBootstrapping } = usePortalAuth();

  if (isBootstrapping) {
    return <Loading message="Verificando sessão do portal..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/portal/login" replace state={{ from: location }} />;
  }

  return <Outlet />;
}

export function PublicOnlyPortalAuth() {
  const location = useLocation();
  const { isAuthenticated, isBootstrapping } = usePortalAuth();

  if (isBootstrapping) {
    return <Loading message="Verificando sessão do portal..." />;
  }

  if (isAuthenticated) {
    const from = (location.state as { from?: { pathname: string; search?: string } })?.from;
    const target =
      from && from.pathname.startsWith("/portal") && !from.pathname.endsWith("/login")
        ? from.pathname + (from.search ?? "")
        : "/portal/tickets";
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}
