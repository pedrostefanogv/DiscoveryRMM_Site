# Chamada de suporte no console — malha WebRTC e controlador de sessão

Este módulo tem duas camadas. `SupportCallMesh` é o **ciclo de vida de mídia**
de uma chamada em pequena malha: até quatro participantes (o próprio + três
pares), um `RTCPeerConnection` por par, transceptores de áudio e vídeo,
negociação, tracks e ICE. `SupportCallSession` (mais abaixo) liga essa malha ao
cliente HTTP, mídia local e NATS escopado para ser usada pela UI. Não há UI nem
HUD aqui; o controlador também não persiste dados.

As seções seguintes descrevem primeiro a malha isolada e depois o controlador.

## Contrato de transporte

```ts
sendSignal(toPeerId, signal)          // publicar para o participante de destino
await mesh.handleSignal(fromPeerId, payload) // entregar o que chegou desse participante
```

O `payload` pode ser o objeto do sinal ou o JSON recebido do transporte. O
envelope da chamada (call id, remetente autenticado etc.) não faz parte deste
módulo. Quem recebe deve passar o `fromPeerId` autenticado pelo transporte, nunca
um campo escrito no corpo do sinal. Os formatos são:

```ts
{ kind: "offer", generation: 1, sdp: "v=0...", iceRestart: false }
{ kind: "answer", generation: 1, sdp: "v=0..." }
{ kind: "candidate", generation: 1, candidate: { candidate, sdpMid, sdpMLineIndex, usernameFragment } }
{ kind: "restart-request", generation: 1 }
```

Sinais de outro papel, de geração antiga, repetidos ou de um par não
registrado são ignorados (`handleSignal` resolve `false`). Só o respondente
recebe ofertas; só o ofertante recebe respostas e pedidos de restart.

## Papéis e ordem de chamada

O participante **recém-chegado é sempre o ofertante** de cada par existente.
Quem já estava na chamada **não oferta** para quem chegou.

```ts
const mesh = new SupportCallMesh({
  selfId: meuParticipanteId,
  rtcConfiguration: { iceServers, iceTransportPolicy },
  sendSignal: (to, signal) => transporte.publicar(to, signal),
  onState: (state) => atualizarControles(state),
  onRemoteStream: (peerId, stream) => associarStreamAoParticipante(peerId, stream),
});

// 1. Ligue o transporte de entrada antes de anunciar presença:
transporte.aoReceber((from, payload) => void mesh.handleSignal(from, payload));

// 2. Se EU sou o recém-chegado, com a lista de quem já estava:
await mesh.join(["participante-a", "participante-b"]);

// 3. Se OUTRO chegou depois de mim, registre-o ANTES da oferta dele chegar:
await mesh.expectPeer("participante-novo");

// 4. Quando o servidor avisar que alguém saiu:
mesh.removePeer("participante-a");

// 5. Fim da chamada (inclusive em erro): fecha tudo.
mesh.close();
```

`expectPeer` cria o par como respondente e não envia oferta nem transceptores
antecipados. `join` cria um par ofertante por id, com transceptores `audio` e
`video` em `sendrecv`, e envia a oferta de geração 1. Os dois são assíncronos:
aguarde-os. Entregar a oferta antes de `expectPeer` termina em `false`; trate a
ordem presença → sinalização no transporte. `join` aceita até três ids por
chamada (o teto é quatro incluindo o próprio participante), configurável para
menos via `maxRemotePeers`.

Ao aplicar a oferta, o respondente **adota os transceptores que o próprio
`setRemoteDescription` criou** (o navegador não reaproveita um `addTransceiver`
anterior: criaria m-lines extras), muda a direção para `sendrecv`, anexa as
tracks locais e só então cria a answer. É por isso que o SDP ofertado sempre
tem áudio e vídeo, mesmo sem nenhuma track ativa ainda.

## Microfone, câmera e troca de track

A captura é responsabilidade de fora do módulo. Chame `getUserMedia` somente
depois de uma ação explícita do usuário e passe as tracks:

```ts
const audio = await navigator.mediaDevices.getUserMedia({ audio: true });
await mesh.setLocalAudioTrack(audio.getAudioTracks()[0]);

mesh.setAudioMuted(true);   // enabled=false; não troca track nem renegocia
mesh.setAudioMuted(false);

const video = await navigator.mediaDevices.getUserMedia({ video: true });
await mesh.setLocalVideoTrack(video.getVideoTracks()[0]); // replaceTrack
mesh.setVideoMuted(true);    // pausa sem renegociar (a câmera continua aberta)

// Para desligar de verdade a câmera, libere a track. O módulo a substitui por
// null via replaceTrack e, com manageLocalTracks=true (padrão), chama stop().
await mesh.setLocalVideoTrack(null);
```

As tracks podem ser anexadas depois de os peers existirem; os transceptores já
estão nos SDPs e `replaceTrack` não cria nova oferta. Trocar de dispositivo é
passar a nova track ao mesmo método. `setVideoMuted` só altera `track.enabled` —
não apaga o LED da câmera; para isso use `setLocalVideoTrack(null)`.

**Posse das tracks locais:** com `manageLocalTracks: true` (padrão), a malha para a
track substituída e todas as tracks locais no `close()`. A track passada não deve
ser reutilizada depois. Se ela for compartilhada com outro consumidor, crie a
malha com `manageLocalTracks: false`; nesse caso o chamador é responsável por
`track.stop()` na troca e no fim. Em ambos os casos o `close()` fecha os peers e
para as tracks remotas recebidas.

## Stream remoto

Há **um `MediaStream` por peer**, agregando as tracks de áudio e vídeo que
chegam no `ontrack` daquele par. `onRemoteStream(peerId, stream)` é chamado quando
a primeira track chega e novamente quando outra track é acrescentada ao mesmo
stream; compare a instância (é a mesma) em vez de criar um novo player a cada
callback.

O módulo não toca áudio. Na UI, mantenha **um único elemento de áudio por
participante remoto** e deixe todas as cópias de vídeo (HUD, mini-grade,
autoimagem) mudas. O stream local não é criado aqui: a autoimagem usa a track
local que o chamador já possui.

## Geração, ICE e reconexão

- A geração é incrementada pelo ofertante a cada oferta nova. Resposta e
  candidatos ecoam a geração da oferta. Ofertas/answers/candidatos de geração
  antiga são descartados; candidatos que chegam antes da descrição remota
  correspondente ficam em buffer limitado e são aplicados quando ela é aceita.
  O limite defensivo é `MAX_BUFFERED_REMOTE_CANDIDATES` (64).
- `await mesh.restartPeer(peerId)` funciona dos dois lados. No ofertante ele
  gera `createOffer({ iceRestart: true })` com a próxima geração; no respondente
  ele envia `restart-request` para o ofertante, que faz a oferta. Assim não há
  duas ofertas concorrentes (glare). Um pedido recebido enquanto a oferta
  anterior aguarda resposta é coalescido e disparado após a answer.
- Candidatos locais são enviados em `onicecandidate` com a geração corrente. O
  evento de fim de coleta (`candidate === null`) não é enviado.
- O módulo **não** tem timers nem decide queda de rede. Ele expõe o estado das
  conexões; a política de reconexão (quando chamar `restartPeer`, tolerância,
  encerrar a chamada) fica na camada de controle.

## Estado

`mesh.getState()` devolve um snapshot imutável por convenção:

```ts
{
  selfId,
  phase: "idle" | "connecting" | "connected" | "degraded" | "failed" | "closed",
  peers: [{
    peerId, role: "offerer" | "answerer", generation,
    connectionState, iceConnectionState,
    hasRemoteAudio, hasRemoteVideo,
  }],
  localAudioMuted, localVideoMuted,
  hasLocalAudioTrack, hasLocalVideoTrack,
}
```

`onState` só é chamado quando o snapshot muda (não a cada evento repetido de
ICE). `degraded` cobre pelo menos um peer conectado com outro ainda não
conectado ou com problema; `failed` é todos os peers em `failed`/`closed`.
`close()` é idempotente e emite o último estado `closed`; depois dele mutações
lançam `SupportCallMeshError` com código `closed` e sinais são ignorados.

## Controlador do console — `SupportCallSession`

O módulo também exporta `SupportCallSession`, um store por sessão de chat que
liga API, mídia local, `SupportCallMesh` e uma conexão NATS escopada. O snapshot
pode ser lido por `getSnapshot()`/`subscribe()` ou pelo hook
`useSupportCall(session)` (que liga o polling enquanto o componente está montado).
O dono do componente cria a sessão e chama `dispose()` no unmount.

```ts
const session = new SupportCallSession({
  sessionId,
  currentUserId: usuarioAtualId,
  onRemoteStream: (peerId, stream) => associarStream(peerId, stream),
});

session.startPolling();           // busca o estado corrente e reconsulta periodicamente
await session.startCall();        // pede microfone neste clique e cria o toque
await session.joinCall();         // convidado/entrar; o aceite do iniciador é automático
await session.enableCamera();     // opt-in explícito, por replaceTrack
session.setAudioMuted(true);      // enabled=false, sem renegociar
await session.setAudioDevice(deviceId);
await session.inviteGuest(userId);
await session.leaveCall();        // ou endCall() para encerrar para todos
await session.dispose();
```

Métodos: `refresh`, `startCall`, `joinCall(callId?)`, `leaveCall`, `endCall`,
`inviteGuest`, `heartbeat`, `restartPeer`, `reconnect`, `setAudioMuted`,
`setVideoMuted`, `enableCamera`, `disableCamera`, `setAudioDevice`,
`setVideoDevice`, `startPolling`, `stopPolling` e `dispose`. O snapshot contém
`phase` (`idle/ringing/active/ended`), `connection`
(`not_joined/joining/connected/degraded/failed`), `call` (DTO/roster),
`me`/`local` (inclui geração e `leaseExpiresAt`), `mesh`, `media`, `canJoin`,
`busy`, `transport` (NATS) e `error` (`{ code, message, source, recoverable }`).

`currentUserId` permite identificar `me` e `canJoin` antes de existir join
local. O `startCall()` adquire o microfone no gesto; se a permissão falhar, não
chama a API. Depois do aceite, o polling detecta `Active` e faz o join
automático para o iniciador. Quem foi convidado usa `joinCall(callId)` a partir
do convite pendente (a API expõe `supportCallsApi.pendingInvites()`). O polling
também reconcilia roster e status; a sessão pausa o heartbeat enquanto um join
que incrementa a geração está em voo e retoma com a geração nova.

O heartbeat padrão é 30 s para um lease de 120 s. `stale_generation`,
`lease_expired`, `not_active`, `call_ended` e códigos correlatos param malha,
NATS e tracks imediatamente e colocam o erro em `state.error` (não recuperável).
Erro de rede em heartbeat antes do vencimento é recuperável e o próximo tick
tenta de novo. O timer não é a única proteção: `heartbeat()` pode ser chamado
manualmente e o lease é conferido localmente antes de classificar falha de rede.

### NATS scoped e envelope da chamada

O `join` devolve `signal` com o JWT escopado, `nkeySeed`, subjects e TTL. O
adaptador padrão (`createBrowserSupportCallTransport`) cria uma instância
isolada de `NatsService`, com `authMode: "jwt_credentials"`, assina somente o
`inboundSubject` (o curinga `.out` da chamada) e publica somente no
`outboundSubject`. Como o broker em modo config usa auth callout, o JWT é
enviado como auth_token — o mesmo caminho das sessões remotas; o seed não é
usado/logado/persistido no browser. O NatsService renova a credencial chamando
novamente o join; a sessão atualiza geração/lease e mantém a malha.

O `join` não traz uma URL WebSocket; o controlador aceita `natsUrl` e cai na
configuração do build/origem (`realtimeConfig` + `resolveNatsWsUrl`). Se o
deployment não publicar NATS nessa URL, injete-a nas opções.

Como o NATS da chamada é um broadcast de todos os `.out` da chamada, o sinal
precisa de destinatário e o remetente é o ID do subject (nunca um campo do
corpo). O envelope JSON publicado é:

```json
{ "v": 1, "type": "signal", "to": "<participantId>", "signal": { "kind": "offer", "generation": 1, "sdp": "v=0...", "iceRestart": false } }
{ "v": 1, "type": "ready", "to": "*" }
```

`signal` é exatamente um `SupportCallMeshSignal`. O `ready` faz um handshake de
presença: cada par só recebe a oferta depois de anunciar que já está inscrito
no wildcard. O `to` é obrigatório no signal (o curinga não é aceito para mídia).
`supportCallSenderKeyFromSubject` valida o formato `...supportcall.{call}.*.out`
e entrega ao controlador a chave normalizada do remetente; mensagens do próprio
participante ou destinadas a outro são ignoradas. O `@/api/nats` agora fornece
o subject efetivo como segundo argumento de `subscribeRaw` para isso.

O `SupportCallSession` escolhe deterministicamente quem oferta cada par: a
chave normalizada menor oferta, e somente depois do `ready` do outro. Isso
evita glare e perda de oferta quando duas pessoas entram quase juntas; o
`SupportCallMesh` continua com a API explícita `join`/`expectPeer` descrita
acima. Um novo `ready` do mesmo par depois da janela de duplicação faz somente
aquele peer ser recriado. O Agent/WebView precisa usar o mesmo envelope e a
mesma regra de papéis; a integração do companion não faz parte desta entrega.

## Limites conhecidos

- Até quatro participantes em malha; acima disso é necessário SFU.
- Só há dois transceptores fixos (um de áudio e um de vídeo). Novas tracks
  substituem as existentes; não se adiciona um segundo vídeo por par.
- `SupportCallMesh` não faz `getUserMedia`, não escolhe dispositivo, não aplica
  bitrate, simulcast, mute remoto nem persistência. `SupportCallSession` usa um
  adaptador injetável para capturar/trocar tracks; não hospeda UI/HUD.
- A entrega dos sinais, a autenticação do remetente, NATS, TURN e o prazo de
  reconexão/encerramento são responsabilidade das camadas externas. O núcleo só
  valida a forma do sinal e o encaminha ao peer correto.
- O ofertante cria dois transceptores antes da oferta. O respondente não cria
  antes: adota os transceptores da oferta remota e os torna `sendrecv`. Em
  ambos os casos o SDP inicial tem duas m-lines, áudio e vídeo, mesmo que
  nenhuma track esteja ativa ainda.

## Testes

Os testes usam um `RTCPeerConnection` falso, com eventos e promises controláveis,
para exercitar os dois papéis, buffering, gerações, ICE restart, tracks, estados e
cleanup. Rode, em `DiscoveryRMM_Site`:

```powershell
npx vitest run src/modules/support-call --config vitest.min.config.mts
```
