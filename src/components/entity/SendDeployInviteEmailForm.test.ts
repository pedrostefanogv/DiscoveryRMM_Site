import { describe, expect, it } from 'vitest';
import { parseRecipientEmails } from './SendDeployInviteEmailForm';

describe('parseRecipientEmails', () => {
  it('separa por vírgula, ponto e vírgula e quebra de linha e remove duplicatas case-insensitive', () => {
    const parsed = parseRecipientEmails(
      'tec1@empresa.com, tec2@empresa.com; TEC1@EMPRESA.COM\ntec3@empresa.com  ',
    );
    expect(parsed).toEqual([
      'tec1@empresa.com',
      'tec2@empresa.com',
      'tec3@empresa.com',
    ]);
  });

  it('retorna lista vazia para entrada em branco', () => {
    expect(parseRecipientEmails('  , ; \n ')).toEqual([]);
  });
});
