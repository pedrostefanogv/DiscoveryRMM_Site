import { describe, expect, it } from 'vitest';
import {
  LINK_STATUSES,
  LINK_STATUS_FILTERS,
  countLinksByStatus,
  linkStatusBadge,
  linkStatusOf,
  matchesLinkStatusFilter,
  type LinkStatus,
} from './linkStatusStyles';

describe('linkStatusOf — precedência documentada', () => {
  it('sem nenhum flag é active (link saudável é o caso comum)', () => {
    expect(linkStatusOf({})).toBe('active');
    expect(linkStatusOf({ isRevoked: false, isExpired: false })).toBe('active');
  });

  it('cada flag sozinho produz o estado esperado', () => {
    expect(linkStatusOf({ isRevoked: true })).toBe('revoked');
    expect(linkStatusOf({ isExpired: true })).toBe('expired');
    expect(linkStatusOf({ isDisabled: true })).toBe('disabled');
  });

  // A ORDEM É DECISÃO DE PRODUTO — estes testes são a especificação dela.
  // revoked > disabled > expired > active
  it('revogado + expirado => revoked (ação deliberada vence o relógio)', () => {
    expect(linkStatusOf({ isRevoked: true, isExpired: true })).toBe('revoked');
  });

  it('desativado + expirado => disabled (a ação de correção é reativar, não renovar)', () => {
    expect(linkStatusOf({ isDisabled: true, isExpired: true })).toBe('disabled');
  });

  it('revogado + desativado => revoked (revogação é terminal, não tem volta)', () => {
    expect(linkStatusOf({ isRevoked: true, isDisabled: true })).toBe('revoked');
  });

  it('os três juntos => revoked (o mais forte ganha)', () => {
    expect(linkStatusOf({ isRevoked: true, isDisabled: true, isExpired: true })).toBe('revoked');
  });

  it('desativado + revogado + expirado com flags em false não promove estado', () => {
    expect(
      linkStatusOf({ isRevoked: false, isDisabled: false, isExpired: true }),
    ).toBe('expired');
  });

  it('null/undefined são tratados como link sem flags (não explode)', () => {
    expect(linkStatusOf(null)).toBe('active');
    expect(linkStatusOf(undefined)).toBe('active');
  });
});

describe('linkStatusOf — backend antigo (sem o campo de desativado)', () => {
  it('ausência de isDisabled NÃO vira disabled', () => {
    // O DTO de hoje (FileShareLinkDto/FileUploadLinkDto) só tem isRevoked/isExpired.
    const dtoAntigo = { isRevoked: false, isExpired: false };
    expect(linkStatusOf(dtoAntigo)).toBe('active');
  });

  it('ausência do campo com link expirado continua expired', () => {
    expect(linkStatusOf({ isRevoked: false, isExpired: true })).toBe('expired');
  });

  it('o campo só conta quando é exatamente true (null/undefined/0 não ativam)', () => {
    expect(linkStatusOf({ isDisabled: null })).toBe('active');
    expect(linkStatusOf({ isDisabled: undefined })).toBe('active');
    // @ts-expect-error — payload cru do backend pode trazer 0/1 em vez de boolean
    expect(linkStatusOf({ isDisabled: 0 })).toBe('active');
  });

  it('aceita os aliases disabled e IsDisabled (payload cru do .NET)', () => {
    expect(linkStatusOf({ disabled: true })).toBe('disabled');
    expect(linkStatusOf({ IsDisabled: true })).toBe('disabled');
    expect(linkStatusOf({ IsDisabled: false })).toBe('active');
  });

  it('funciona com um DTO real do api/files.ts (share e upload)', () => {
    // Campos que o DTO realmente tem hoje (tipos.ts / files.ts).
    const shareLink = {
      id: 'l1',
      shortCode: 'abc123',
      title: 'Link',
      requirePasscode: false,
      expiresAtUtc: '2026-01-01T00:00:00Z',
      downloadCount: 3,
      isRevoked: true,
      isExpired: false,
    };
    expect(linkStatusOf(shareLink)).toBe('revoked');

    const uploadLink = { ...shareLink, isRevoked: false, isExpired: true };
    expect(linkStatusOf(uploadLink)).toBe('expired');
  });
});

describe('linkStatusBadge', () => {
  it('devolve label pt-BR e cor válida para cada estado', () => {
    const coresValidas = ['success', 'warning', 'slate', 'danger'];
    for (const status of LINK_STATUSES) {
      const badge = linkStatusBadge(status);
      expect(badge.label.length).toBeGreaterThan(0);
      expect(coresValidas).toContain(badge.color);
    }
  });

  it('labels exatos em pt-BR (contrato visual das abas)', () => {
    expect(linkStatusBadge('active')).toEqual({ label: 'Ativo', color: 'success' });
    expect(linkStatusBadge('expired')).toEqual({ label: 'Expirado', color: 'warning' });
    expect(linkStatusBadge('revoked')).toEqual({ label: 'Revogado', color: 'danger' });
    expect(linkStatusBadge('disabled')).toEqual({ label: 'Desativado', color: 'slate' });
  });

  it('cada estado tem uma cor DIFERENTE (status precisa ser distinguível de relance)', () => {
    const cores = LINK_STATUSES.map((s) => linkStatusBadge(s).color);
    expect(new Set(cores).size).toBe(LINK_STATUSES.length);
  });
});

describe('LINK_STATUS_FILTERS', () => {
  it('cobre Todos + os 4 estados, sem repetir', () => {
    const valores = LINK_STATUS_FILTERS.map((f) => f.value);
    expect(valores).toEqual(['all', 'active', 'expired', 'revoked', 'disabled']);
    expect(new Set(valores).size).toBe(valores.length);
  });

  it('todo estado de LINK_STATUSES tem um filtro correspondente', () => {
    const valores = LINK_STATUS_FILTERS.map((f) => f.value);
    for (const status of LINK_STATUSES) {
      expect(valores).toContain(status);
    }
  });

  it('todo filtro tem label pt-BR não vazio', () => {
    for (const filtro of LINK_STATUS_FILTERS) {
      expect(filtro.label.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('matchesLinkStatusFilter', () => {
  it('all aceita qualquer estado', () => {
    for (const status of LINK_STATUSES) {
      expect(matchesLinkStatusFilter(status, 'all')).toBe(true);
    }
  });

  it('filtro específico aceita só o próprio estado', () => {
    for (const status of LINK_STATUSES) {
      for (const outro of LINK_STATUSES) {
        expect(matchesLinkStatusFilter(status, outro)).toBe(status === outro);
      }
    }
  });

  it('integra com linkStatusOf (link revogado e expirado cai no filtro Revogados)', () => {
    const status = linkStatusOf({ isRevoked: true, isExpired: true });
    expect(matchesLinkStatusFilter(status, 'revoked')).toBe(true);
    expect(matchesLinkStatusFilter(status, 'expired')).toBe(false);
  });
});

describe('countLinksByStatus', () => {
  it('conta cada estado e soma o total', () => {
    const links = [
      { isRevoked: false, isExpired: false },
      { isRevoked: false, isExpired: false },
      { isRevoked: true, isExpired: false },
      { isRevoked: false, isExpired: true },
      { isDisabled: true, isExpired: true },
    ];
    const counts = countLinksByStatus(links);
    expect(counts).toEqual({ active: 2, expired: 1, revoked: 1, disabled: 1 });
    const total = LINK_STATUSES.reduce((acc, s) => acc + counts[s], 0);
    expect(total).toBe(links.length);
  });

  it('lista vazia ou nula devolve zeros (não quebra o chip)', () => {
    const zeros = { active: 0, expired: 0, revoked: 0, disabled: 0 };
    expect(countLinksByStatus([])).toEqual(zeros);
    expect(countLinksByStatus(null)).toEqual(zeros);
    expect(countLinksByStatus(undefined)).toEqual(zeros);
  });

  it('aguenta os 5 estados no formato de LINK_STATUSES', () => {
    const todos: LinkStatus[] = [...LINK_STATUSES];
    expect(todos).toHaveLength(4);
  });
});

