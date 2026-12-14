import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Normaliza CRLF -> LF: as asserções de layout comparam trechos multilinha,
// independentemente do line ending do checkout no Windows.
const SESSION_SRC = readFileSync(
  resolve(__dirname, '../../src/pages/agents/RemoteSession.tsx'),
  'utf8',
).replace(/\r\n/g, '\n');

/**
 * Ajustes de UI da barra superior da conexão remota:
 *  - o seletor de qualidade (Auto/HD/Manual) só aparece DEPOIS que a sessão de
 *    tela conectou — antes disso não há stream para ajustar;
 *  - o seletor de tipo (Tela/Terminal/...) fica SEMPRE ao lado do indicador de
 *    transporte (NATS/WebRTC), sem que os controles só-da-tela o empurrem.
 */
describe('barra superior da conexão remota', () => {
  it('esconde os controles de qualidade até a sessão de tela conectar', () => {
    // O bloco de qualidade é gated por screenSession: sem a sessão viva ele
    // nem é montado (o start da sessão usa o padrão Auto).
    expect(SESSION_SRC).toContain("activeTab === 'screen' && screenSession && (");
  });

  it('mantém o seletor de tipo colado ao indicador de transporte', () => {
    const quality = SESSION_SRC.indexOf('Modo de qualidade da imagem');
    const typeSelect = SESSION_SRC.indexOf('aria-label="Seção do acesso remoto"');
    const transportBadge = SESSION_SRC.indexOf('<TransportBadge info=');

    expect(quality).toBeGreaterThan(-1);
    expect(typeSelect).toBeGreaterThan(-1);
    expect(transportBadge).toBeGreaterThan(-1);

    // Ordem na barra: controles de qualidade -> tipo -> transporte.
    expect(quality).toBeLessThan(typeSelect);
    expect(typeSelect).toBeLessThan(transportBadge);

    // Nada de qualidade entre o tipo e o selo: o par fica sempre adjacente.
    const between = SESSION_SRC.slice(typeSelect, transportBadge);
    expect(between).not.toContain('Ajustes finos de imagem');
    expect(between).not.toContain('Modo de qualidade');

    // Seletor e selo no MESMO item flex: quando a barra quebra em 2 linhas em
    // janelas estreitas, o par não pode se separar.
    expect(SESSION_SRC).toContain(
      '<div className="flex items-center gap-2">\n' +
        '            <div className="flex items-center gap-0.5">\n' +
        '              <Icon name={TAB_ICONS[activeTab]}',
    );
  });

  it('tem um único seletor de tipo (sem duplicar a barra)', () => {
    // title + aria-label do MESMO select.
    const occurrences = SESSION_SRC.split('Seção do acesso remoto').length - 1;
    expect(occurrences).toBe(2);
  });
});
