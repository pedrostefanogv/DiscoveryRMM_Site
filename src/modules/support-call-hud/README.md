# support-call-hud

Módulo isolado do card flutuante de câmera da chamada de suporte. Não conhece
a chamada, o WebRTC nem a sessão remota: recebe os streams e os controles prontos.

## Uso

```tsx
const boundsRef = useRef<HTMLDivElement | null>(null);

<div ref={boundsRef} className="relative ...">
  {/* o contêiner precisa ser o mesmo que entra em fullscreen */}
  {cameraDaPessoaAtendidaLigada && (
    <SupportCallHud
      boundsRef={boundsRef}
      primaryVideo={{ id: "pessoa-atendida", label: "Pessoa atendida", stream }}
      guestVideos={convidadosComCamera}
      status={statusDaChamada}
      controls={<ControlesDaChamada />}
    />
  )}
</div>
```

O HUD deve ficar **dentro** da árvore que entra em fullscreen (não usar portal para
`body`). `boundsRef` precisa apontar para o ancestral posicionado que contém o card.

## Contrato

- **Áudio:** o HUD é mudo por padrão (`muted`). Mantenha um único elemento de áudio
  fora dos cards; HUD, mini-grade e painel são apenas cópias visuais mudas.
- **Câmera:** o chamador só monta o HUD com a câmera principal ligada. `status`
  diferente de `connected` oculta os quadros e mostra um placeholder (não deixa
  imagem congelada). Convidados com `stream === null` não aparecem.
- **Posição:** canto superior direito; arraste, setas (`Shift` acelera) e `Home`/duplo
  clique. A preferência local é clampada ao contêiner atual; resize, fullscreen e a
  mini-grade de convidados recalculam o limite sem perder a posição desejada.
- **Entrada:** a alça usa Pointer Capture (mouse e toque). A raiz para a propagação
  de ponteiro, mouse, roda e teclado; o viewer pode continuar ouvindo no `document`.
  Listeners globais com `capture=true` devem ignorar `[data-support-call-hud]`.
- **Controles:** `controls` é um `ReactNode`; a acessibilidade dos botões é do
  consumidor (use `<button type="button">` com nome acessível).

## Exports

`SupportCallHud` (componente) e `clampHudPosition`, `defaultHudPosition`,
`resolveHudPosition`, `readStoredHudPosition`, `storeHudPosition`,
`clearStoredHudPosition` (primitivas puras) em `index.ts`.

Testes: `npx vitest run src/modules/support-call-hud --config vitest.min.config.mts`
a partir de `DiscoveryRMM_Site`.
