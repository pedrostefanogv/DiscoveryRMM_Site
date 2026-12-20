import { useEffect, useSyncExternalStore } from "react";
import type { SupportCallSession } from "./supportCallSession";
import type { SupportCallSessionState } from "./supportCallSession";

const subscribeNothing = () => () => undefined;

/**
 * Liga o store da sessão ao React. O chamador (provider/hook de tela) cria a
 * SupportCallSession e é dono do dispose; aqui só há assinatura e, por padrão,
 * o polling é ligado enquanto o componente estiver montado.
 *
 * ```tsx
 * const session = useMemo(() => new SupportCallSession({ sessionId, currentUserId }), [sessionId, currentUserId]);
 * useEffect(() => () => { void session.dispose(); }, [session]);
 * const state = useSupportCall(session);
 * ```
 */
export function useSupportCall(
  session: SupportCallSession | null,
  options?: { autoPoll?: boolean },
): SupportCallSessionState | null {
  const autoPoll = options?.autoPoll ?? true;
  const state = useSyncExternalStore(
    session ? session.subscribe : subscribeNothing,
    () => (session ? session.getSnapshot() : null),
    () => null,
  );

  useEffect(() => {
    if (!session || !autoPoll) return;
    session.startPolling();
    return () => session.stopPolling();
  }, [session, autoPoll]);

  return state;
}
