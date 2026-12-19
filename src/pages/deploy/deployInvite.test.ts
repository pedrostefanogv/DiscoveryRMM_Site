import { describe, expect, it } from 'vitest';
import { ApiError } from '@/api';
import type { DeployScriptLimits } from '@/api';
import {
  describeDeployDeliveryError,
  hasDeployScriptErrors,
  scriptDownloadName,
  toDeployScriptDraft,
  toDeployScriptSettings,
  validateDeployScriptDraft,
} from './deployInvite';

const LIMITS: DeployScriptLimits = {
  channel: { values: ['online', 'offline'] },
  downloadTimeoutSec: { min: 30, max: 3600 },
  installTimeoutSec: { min: 60, max: 7200 },
  retryCount: { min: 0, max: 20 },
  retryIntervalSec: { min: 1, max: 300 },
};

const DEFAULTS = {
  channel: 'online' as const,
  installDir: '',
  downloadTimeoutSec: 600,
  installTimeoutSec: 1800,
  retryCount: 3,
  retryIntervalSec: 10,
  verboseLog: false,
};

describe('validateDeployScriptDraft', () => {
  it('aceita os defaults da API', () => {
    const draft = toDeployScriptDraft(DEFAULTS);
    const errors = validateDeployScriptDraft(draft, LIMITS);
    expect(errors).toEqual({});
    expect(hasDeployScriptErrors(errors)).toBe(false);
    expect(toDeployScriptSettings(draft)).toEqual(DEFAULTS);
  });

  it('rejeita valores fora dos limites e não inteiros', () => {
    const errorLow = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), downloadTimeoutSec: '0' },
      LIMITS,
    );
    expect(errorLow.downloadTimeoutSec).toContain('30 e 3600');

    const errorHigh = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), retryCount: '21' },
      LIMITS,
    );
    expect(errorHigh.retryCount).toContain('0 e 20');

    const errorFraction = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), installTimeoutSec: '90.5' },
      LIMITS,
    );
    expect(errorFraction.installTimeoutSec).toContain('inteiro');

    const errorEmpty = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), retryIntervalSec: '' },
      LIMITS,
    );
    expect(errorEmpty.retryIntervalSec).toBeTruthy();
  });

  it('valida a pasta de instalação opcional', () => {
    const empty = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), installDir: '   ' },
      LIMITS,
    );
    expect(empty.installDir).toBeUndefined();

    const absolute = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), installDir: 'C:\\Program Files\\Discovery' },
      LIMITS,
    );
    expect(absolute.installDir).toBeUndefined();

    const relative = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), installDir: 'Discovery\\Agent' },
      LIMITS,
    );
    expect(relative.installDir).toContain('caminho absoluto');

    const invalidChars = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), installDir: 'C:\\Program Files\\<x>' },
      LIMITS,
    );
    expect(invalidChars.installDir).toContain('caracteres inválidos');

    const tooLong = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), installDir: 'C:\\' + 'a'.repeat(300) },
      LIMITS,
    );
    expect(tooLong.installDir).toContain('260');
  });

  it('rejeita canal fora dos valores permitidos pela API', () => {
    const errors = validateDeployScriptDraft(
      { ...toDeployScriptDraft(DEFAULTS), channel: 'offline' },
      { ...LIMITS, channel: { values: ['online'] } },
    );
    expect(errors.channel).toContain('Canal indisponível');
  });
});

describe('describeDeployDeliveryError', () => {
  it('traduz token inválido/expirado/revogado', () => {
    expect(describeDeployDeliveryError(new ApiError(401, 'Token inválido'))).toBe(
      'Convite inválido, expirado ou revogado. Gere um novo convite.',
    );
  });

  it('mostra a mensagem de vínculo existente para 409', () => {
    expect(describeDeployDeliveryError(new ApiError(409, 'conflict'))).toBe(
      'Esta máquina já está vinculada; nenhum registro foi alterado.',
    );
  });

  it('detalha erro de configuração inválida (400) usando os erros estruturados', () => {
    const error = new ApiError(400, 'bad', [
      { field: 'downloadTimeoutSec', message: 'downloadTimeoutSec fora do intervalo' },
    ]);
    expect(describeDeployDeliveryError(error)).toBe(
      'Configuração inválida: downloadTimeoutSec fora do intervalo',
    );
    expect(describeDeployDeliveryError(new ApiError(400, 'bad'))).toBe(
      'Configuração inválida. Revise os campos e tente novamente.',
    );
  });

  it('distingue servidor inalcançável e indisponibilidade', () => {
    expect(describeDeployDeliveryError(new TypeError('Failed to fetch'))).toBe(
      'Não foi possível alcançar o servidor. Verifique a conexão e tente novamente.',
    );
    expect(describeDeployDeliveryError(new ApiError(503, 'down'))).toBe(
      'Servidor indisponível no momento. Tente novamente em instantes.',
    );
  });

  it('cobre convite inexistente (404)', () => {
    expect(describeDeployDeliveryError(new ApiError(404, 'not found'))).toBe(
      'Convite não encontrado. Gere um novo convite.',
    );
  });
});

describe('scriptDownloadName', () => {
  it('deriva o .ps1 do nome do arquivo .dagent', () => {
    expect(scriptDownloadName('discovery-agent.dagent')).toBe('discovery-agent.install.ps1');
    expect(scriptDownloadName('')).toBe('discovery-agent-install.ps1');
  });
});
