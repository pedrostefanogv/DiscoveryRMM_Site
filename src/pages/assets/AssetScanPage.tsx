import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import jsQR from "jsqr";
import toast from "react-hot-toast";
import { Badge, Button, Card, CardHeader, Icon, Input, Loading, PageHeader } from "@/components/ui";
import { useAuth } from "@/auth/AuthContext";
import { useAssetByQrToken, useCreatePublicAssetTicket, usePublicAssetQr } from "@/hooks/useAssets";

function extractToken(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/a\/([^/?#]+)/i);
  return match ? decodeURIComponent(match[1]) : trimmed;
}

export default function AssetScanPage() {
  const { token: paramToken } = useParams<{ token?: string }>();
  const navigate = useNavigate();

  const [scanning, setScanning] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const unmountedRef = useRef(false);

  // Public ticket form state (only used when mode === "public_ticket")
  const [requesterName, setRequesterName] = useState("");
  const [requesterEmail, setRequesterEmail] = useState("");
  const [ticketTitle, setTicketTitle] = useState("");
  const [ticketDesc, setTicketDesc] = useState("");
  const [ticketSubmitted, setTicketSubmitted] = useState<string | null>(null);

  const { isAuthenticated } = useAuth();
  const authAsset = useAssetByQrToken(paramToken, Boolean(paramToken) && isAuthenticated);
  const publicQr = usePublicAssetQr(paramToken && !isAuthenticated ? paramToken : undefined);
  const createPublicTicket = useCreatePublicAssetTicket();

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopCamera();
    };
  }, []);

  const handleDecoded = (decoded: string) => {
    const token = extractToken(decoded);
    if (!token) return;
    stopCamera();
    navigate(`/a/${encodeURIComponent(token)}`);
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError("Câmera indisponível neste dispositivo. Envie uma foto do QR Code.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      if (unmountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setScanning(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const tick = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(img.data, img.width, img.height);
            if (code?.data) {
              handleDecoded(code.data);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setCameraError("Permissão de câmera negada ou erro ao iniciar vídeo.");
      setScanning(false);
    }
  };

  const handleFileUpload = (file?: File) => {
    if (!file) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(data.data, data.width, data.height);
        if (code?.data) {
          handleDecoded(code.data);
        } else {
          toast.error("Não foi possível ler o QR Code na imagem.");
        }
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      toast.error("Falha ao carregar imagem.");
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleSubmitPublicTicket = async () => {
    if (!paramToken) return;
    if (!requesterName.trim() || !requesterEmail.trim() || !ticketDesc.trim()) {
      toast.error("Preencha nome, e-mail e descrição do problema.");
      return;
    }
    try {
      const res = await createPublicTicket.mutateAsync({
        token: paramToken,
        body: {
          requesterName: requesterName.trim(),
          requesterEmail: requesterEmail.trim(),
          title: ticketTitle.trim() || ticketDesc.trim().slice(0, 80),
          description: ticketDesc.trim(),
        },
      });
      setTicketSubmitted(res.ticketNumber || res.ticketId || "OK");
      toast.success("Chamado aberto com sucesso!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao abrir chamado.");
    }
  };

  // Mode 1: Resolved QR Token (/a/:token)
  if (paramToken) {
    if (isAuthenticated) {
      if (authAsset.isLoading) return <Loading message="Carregando ativo..." />;
      if (authAsset.data) {
        const asset = authAsset.data;
        return (
          <div className="mx-auto max-w-lg py-10 px-4">
            <Card className="space-y-4">
              <CardHeader
                title={asset.name}
                subtitle={`Tag: ${asset.assetTag} · ${asset.category}`}
                action={<Badge color="success">{asset.status}</Badge>}
              />
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs text-muted">Fabricante / Modelo</div>
                  <div className="text-foreground">
                    {[asset.manufacturer, asset.model].filter(Boolean).join(" ") || "—"}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted">Série</div>
                  <div className="font-mono text-foreground">{asset.serialNumber || "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Responsável</div>
                  <div className="text-foreground">{asset.assignedToName || "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-muted">Site</div>
                  <div className="text-foreground">{asset.siteName || "—"}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-2">
                <Link to={`/clients/${asset.clientId}?tab=ativos`}>
                  <Button variant="primary" size="sm">Ver no Cliente</Button>
                </Link>
                <Link to="/assets/scan">
                  <Button variant="secondary" size="sm">Escanear outro</Button>
                </Link>
              </div>
            </Card>
          </div>
        );
      }
      if (authAsset.isError) {
        return (
          <div className="mx-auto max-w-md py-16 px-4">
            <Card className="text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-danger/15">
                <Icon name="warning" className="h-6 w-6 text-danger" />
              </div>
              <h1 className="text-lg font-semibold text-foreground">
                Ativo não encontrado ou sem permissão
              </h1>
              <p className="text-sm text-muted">
                Não foi possível localizar um ativo válido para esta etiqueta QR no seu escopo de acesso.
              </p>
              <div className="flex justify-center gap-2">
                <Link to="/assets">
                  <Button variant="primary">Ir para Ativos</Button>
                </Link>
                <Link to="/assets/scan">
                  <Button variant="secondary">Escanear outro</Button>
                </Link>
              </div>
            </Card>
          </div>
        );
      }
    }

    if (publicQr.isLoading) return <Loading message="Verificando etiqueta QR..." />;
    const resolved = publicQr.data;

    if (publicQr.isError || !resolved || resolved.mode === "login_required") {
      return (
        <div className="mx-auto max-w-md py-16 px-4">
          <Card className="text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-primary/15">
              <Icon name="lock" className="h-6 w-6 text-primary" />
            </div>
            <h1 className="text-lg font-semibold text-foreground">Autenticação necessária</h1>
            <p className="text-sm text-muted">
              Por segurança, esta organização exige login para visualizar ou abrir chamados a partir desta etiqueta QR.
            </p>
            <div className="flex justify-center gap-2">
              <Link
                to="/auth/login"
                state={{ from: { pathname: `/a/${paramToken}` } }}
              >
                <Button variant="primary">Fazer Login</Button>
              </Link>
              <Link to="/assets/scan">
                <Button variant="secondary">Escanear outro</Button>
              </Link>
            </div>
          </Card>
        </div>
      );
    }

    if (ticketSubmitted) {
      return (
        <div className="mx-auto max-w-md py-16 px-4">
          <Card className="text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-success/15">
              <Icon name="check_circle" className="h-6 w-6 text-success" />
            </div>
            <h1 className="text-lg font-semibold text-foreground">Chamado registrado!</h1>
            <p className="text-sm text-muted">
              Protocolo: <strong className="font-mono text-foreground">{ticketSubmitted}</strong>
            </p>
            <p className="text-xs text-muted">Nossa equipe técnica foi notificada.</p>
          </Card>
        </div>
      );
    }

    return (
      <div className="mx-auto max-w-lg py-10 px-4">
        <Card className="space-y-4">
          <CardHeader
            title={resolved.branding?.companyName || "Abertura Rápida de Chamado"}
            subtitle={
              resolved.assetCodeDisplay
                ? `Identificador da etiqueta: ${resolved.assetCodeDisplay}`
                : "Informe o problema encontrado neste equipamento."
            }
          />
          <Badge color="accent">Abertura pública segura (sem dados sensíveis expostos)</Badge>
          <div className="space-y-3">
            <Input
              label="Seu nome"
              value={requesterName}
              onChange={(e) => setRequesterName(e.target.value)}
            />
            <Input
              label="Seu e-mail"
              type="email"
              value={requesterEmail}
              onChange={(e) => setRequesterEmail(e.target.value)}
            />
            <Input
              label="Título do problema"
              value={ticketTitle}
              onChange={(e) => setTicketTitle(e.target.value)}
              placeholder="Ex.: Monitor sem imagem"
            />
            <Input
              label="Descrição"
              value={ticketDesc}
              onChange={(e) => setTicketDesc(e.target.value)}
              placeholder="Detalhe o ocorrido..."
            />
            <Button
              variant="primary"
              className="w-full"
              loading={createPublicTicket.isPending}
              onClick={handleSubmitPublicTicket}
            >
              Abrir Chamado
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  // Mode 2: Scanner (/assets/scan)
  return (
    <div className="mx-auto max-w-xl space-y-6">
      <PageHeader
        title="Scanner de QR Code (CMDB)"
        description="Aponte a câmera para a etiqueta do ativo ou envie uma foto."
      />
      <Card className="space-y-4">
        <div className="relative overflow-hidden rounded-xl border border-border bg-black/80 aspect-video flex items-center justify-center">
          <video ref={videoRef} className={scanning ? "h-full w-full object-cover" : "hidden"} playsInline muted />
          <canvas ref={canvasRef} className="hidden" />
          {!scanning && (
            <div className="text-center text-muted space-y-2 p-4">
              <Icon name="qr_code_scanner" className="h-10 w-10 mx-auto" />
              <p className="text-sm">Câmera parada</p>
            </div>
          )}
        </div>

        {cameraError && <p className="text-xs text-danger">{cameraError}</p>}

        <div className="flex flex-wrap items-center gap-2">
          {!scanning ? (
            <Button variant="primary" onClick={startCamera}>
              <Icon name="videocam" className="h-4 w-4" />
              Iniciar Câmera
            </Button>
          ) : (
            <Button variant="secondary" onClick={stopCamera}>
              Parar Câmera
            </Button>
          )}

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface-light px-4 py-2 text-sm font-semibold text-foreground hover:bg-surface-hover">
            <Icon name="upload" className="h-4 w-4" />
            <span>Enviar Foto</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
            />
          </label>
        </div>

        <div className="border-t border-border pt-4 flex gap-2">
          <div className="flex-1">
            <Input
              placeholder="Ou cole o token/URL da etiqueta..."
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
            />
          </div>
          <Button variant="secondary" onClick={() => handleDecoded(manualCode)}>
            Abrir
          </Button>
        </div>
      </Card>
    </div>
  );
}
