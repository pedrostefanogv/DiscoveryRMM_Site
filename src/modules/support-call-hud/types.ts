import type { ReactNode, RefObject } from 'react';

/** Uma câmera exibida no HUD. stream null = ainda sem vídeo (placeholders). */
export interface SupportCallHudFeed {
  id: string;
  label: string;
  stream: MediaStream | null;
}

/** Só 'connected' pode exibir quadros; os outros estados usam placeholder. */
export type SupportCallHudStatus = 'connected' | 'connecting' | 'reconnecting';

export interface SupportCallHudProps {
  /** Contêiner posicionado que limita o arraste E contém o fullscreen. */
  boundsRef: RefObject<HTMLElement | null>;
  /** Câmera principal: a pessoa atendida. O HUD só deve ser montado com ela ligada. */
  primaryVideo: SupportCallHudFeed;
  /** Câmeras de convidados; aparecem na mini-grade, nunca em cards soltos. */
  guestVideos?: readonly SupportCallHudFeed[];
  /** Botões da chamada fornecidos pelo consumidor (mudo, câmera, encerrar...). */
  controls?: ReactNode;
  /** Estado da conexão. Durante reconexão nenhum quadro fica congelado. */
  status?: SupportCallHudStatus;
  /** Padrão true. Mantenha mudo: o áudio deve ter UM sink fora dos cards. */
  muted?: boolean;
  className?: string;
}
