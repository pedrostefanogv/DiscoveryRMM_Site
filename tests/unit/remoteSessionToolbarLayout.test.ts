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
    //
    // A checagem é pelo WRAPPER imediatamente acima do par, e não pela string
    // exata de className: o wrapper já ganhou classes utilitárias de
    // responsividade (`hidden ... lg:flex`) e a asserção literal quebrava por
    // isso, sem nenhuma mudança de layout. O que importa é o item flex que
    // contém os dois.
    // Ancorado no PRÓPRIO select para não depender de quantas vezes o mesmo div
    // aparece no arquivo: o grupo interno é o <div className= mais próximo ANTES
    // do select; o wrapper do par é o <div className= anterior a esse.
    const beforeSelect = SESSION_SRC.slice(0, typeSelect);
    const innerDiv = beforeSelect.lastIndexOf('<div className="');
    expect(innerDiv).toBeGreaterThan(-1);
    expect(beforeSelect.slice(innerDiv).split('\n')[0]).toContain('gap-0.5');

    const beforeInner = beforeSelect.slice(0, innerDiv);
    const wrapperDiv = beforeInner.lastIndexOf('<div className="');
    expect(wrapperDiv).toBeGreaterThan(-1);
    const wrapperLine = beforeInner.slice(wrapperDiv).split('\n')[0];
    expect(wrapperLine).toContain('items-center');
    expect(wrapperLine).toContain('gap-2');

    // E o selo de transporte fecha o MESMO grupo (vem depois do par).
    expect(transportBadge).toBeGreaterThan(typeSelect);
  });

  it('tem um único seletor de tipo (sem duplicar a barra)', () => {
    // title + aria-label do MESMO select.
    const occurrences = SESSION_SRC.split('Seção do acesso remoto').length - 1;
    expect(occurrences).toBe(2);
  });
});
