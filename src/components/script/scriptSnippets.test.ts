import { describe, expect, it } from 'vitest';
import {
  snippetReadCustomField,
  snippetReadParam,
  snippetSkipSignal,
  snippetWriteCustomField,
} from './scriptSnippets';

describe('scriptSnippets', () => {
  it('gera snippets de leitura de parâmetro compatíveis por linguagem', () => {
    expect(snippetReadParam('pasta', 'string', 'powershell')).toContain('$env:MDZ_PARAM_PASTA');
    const psNum = snippetReadParam('limite', 'number', 'powershell');
    expect(psNum).toContain('$env:MDZ_PARAM_LIMITE');
    expect(psNum).not.toContain('??');

    const pyNum = snippetReadParam('limite', 'number', 'python');
    expect(pyNum).toContain('import os');
    expect(pyNum).toContain('os.environ.get("MDZ_PARAM_LIMITE"');

    expect(snippetReadParam('ativo', 'boolean', 'batch')).toContain('%MDZ_PARAM_ATIVO%');
    expect(snippetReadParam('modo', 'string', 'shell')).toContain('${MDZ_PARAM_MODO:-}');
  });

  it('gera snippets de leitura e gravação de campos customizados válidos', () => {
    const readWithHyphen = snippetReadCustomField('anydesk-id', 'powershell');
    expect(readWithHyphen).toContain('$anydesk_id');
    expect(readWithHyphen).toContain("$__cf.'anydesk-id'");

    expect(snippetReadCustomField('anydesk_id', 'python')).toContain('MDZ_CUSTOM_FIELDS');
    expect(snippetWriteCustomField('anydesk_id', 'Text', 'powershell')).toContain('MDZ_COLLECT:');
    expect(snippetWriteCustomField('qtd', 'Number', 'python')).toContain('MDZ_COLLECT:');

    const batchWrite = snippetWriteCustomField('anydesk_id', 'Text', 'batch');
    expect(batchWrite).toBe('echo MDZ_COLLECT: {"name":"anydesk_id","value":"valor"}');

    expect(snippetSkipSignal('powershell')).toContain('MDZ_SKIP:');
  });
});
