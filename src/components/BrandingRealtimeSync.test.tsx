import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider, useTheme } from "@/theme/ThemeContext";
import { BrandingRealtimeSync } from "@/components/BrandingRealtimeSync";

const subscribeMock = vi.fn();
const unsubscribeMock = vi.fn();

vi.mock("@/api/nats", () => ({
  getNatsService: () => ({
    subscribe: subscribeMock,
    unsubscribe: unsubscribeMock,
  }),
}));

vi.mock("@/auth/AuthContext", () => ({
  useAuth: () => ({ isAuthenticated: true }),
}));

vi.mock("@/config/realtime", () => ({
  realtimeConfig: { useNats: true, natsEnabled: true },
}));

function BrandProbe() {
  const { branding } = useTheme();
  return <span data-testid="brand-name">{branding.applicationName}</span>;
}

describe("BrandingRealtimeSync", () => {
  beforeEach(() => {
    localStorage.clear();
    subscribeMock.mockReset();
    unsubscribeMock.mockReset();
    subscribeMock.mockResolvedValue(true);
  });

  it("subscribes to public.branding.updated and applies live branding updates", async () => {
    let capturedHandler: ((event: unknown) => void) | undefined;
    subscribeMock.mockImplementation(async (_subject: string, cb: (event: unknown) => void) => {
      capturedHandler = cb;
      return true;
    });

    const { unmount } = render(
      <ThemeProvider>
        <BrandingRealtimeSync />
        <BrandProbe />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(subscribeMock).toHaveBeenCalledWith(
        "public.branding.updated",
        expect.any(Function),
        { connectIfNeeded: false },
      );
    });

    capturedHandler?.({ applicationName: "Live NATS Brand", primaryColor: "#0ea5e9" });

    await waitFor(() => {
      expect(screen.getByTestId("brand-name").textContent).toBe("Live NATS Brand");
    });

    unmount();
    expect(unsubscribeMock).toHaveBeenCalledWith("public.branding.updated", expect.any(Function));
  });
});
