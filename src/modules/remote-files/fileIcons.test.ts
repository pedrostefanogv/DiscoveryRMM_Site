import { describe, it, expect } from 'vitest';
import { fileKindOf, extensionOf } from './fileKind';

describe('extensionOf', () => {
  it('extrai a extensao em minusculas', () => {
    expect(extensionOf('Install.LOG')).toBe('log');
    expect(extensionOf('logs.db')).toBe('db');
  });

  it('retorna vazio quando nao ha extensao', () => {
    expect(extensionOf('sem-extensao')).toBe('');
    expect(extensionOf('nome.')).toBe('');
    expect(extensionOf('.gitignore')).toBe('gitignore');
  });

  it('usa apenas o ultimo segmento', () => {
    expect(extensionOf('backup.tar.gz')).toBe('gz');
    expect(extensionOf('a.b.c')).toBe('c');
  });
});

describe('fileKindOf', () => {
  it('trata diretorios como pasta antes de olhar a extensao', () => {
    expect(fileKindOf('logs.db', true)).toBe('folder');
    expect(fileKindOf('pasta.zip', true)).toBe('folder');
  });

  it('classifica as familias usadas na tela de arquivos remotos', () => {
    expect(fileKindOf('logs.db')).toBe('database');
    expect(fileKindOf('installer.log')).toBe('log');
    expect(fileKindOf('discovery.exe')).toBe('executable');
    expect(fileKindOf('pacote.zip')).toBe('archive');
    expect(fileKindOf('backup.tar.gz')).toBe('archive');
    expect(fileKindOf('relatorio.xlsx')).toBe('sheet');
    expect(fileKindOf('manual.pdf')).toBe('pdf');
    expect(fileKindOf('captura.PNG')).toBe('image');
    expect(fileKindOf('script.ps1')).toBe('code');
    expect(fileKindOf('config.json')).toBe('config');
    expect(fileKindOf('notas.txt')).toBe('text');
    expect(fileKindOf('disco.iso')).toBe('disk');
    expect(fileKindOf('library.dll')).toBe('executable');
    expect(fileKindOf('fonte.ttf')).toBe('font');
  });

  it('trata dotfiles como configuracao e desconhecidos como arquivo', () => {
    expect(fileKindOf('.gitignore')).toBe('config');
    expect(fileKindOf('.env')).toBe('config');
    expect(fileKindOf('arquivo.xyz')).toBe('file');
    expect(fileKindOf('sem-extensao')).toBe('file');
    expect(fileKindOf('nome.')).toBe('file');
    expect(fileKindOf('')).toBe('file');
  });

  it('nao confunde arquivos com nome parecido de pasta', () => {
    expect(fileKindOf('relatorios')).toBe('file');
    expect(fileKindOf('C:\\Windows\\System32')).toBe('file');
  });
});

// ---------------------------------------------------------------------------
// Cobertura ampliada (task-17): extensoes novas, regressao das principais e
// bordas de nome (sem extensao, dotfiles, espaco no fim).
// ---------------------------------------------------------------------------

describe('fileKindOf: extensoes adicionadas', () => {
  it.each([
    // Compactados
    ['pacote.lz', 'archive'],
    ['pacote.lzma', 'archive'],
    ['bundle.br', 'archive'],
    ['legado.arj', 'archive'],
    ['compact.z', 'archive'],
    ['parte.001', 'archive'],
    // Bancos
    ['base.mdf', 'database'],
    ['base.ldf', 'database'],
    ['base.sqlite3', 'database'],
    // Codigo
    ['script.psd1', 'code'],
    ['modulo.psm1', 'code'],
    ['app.kt', 'code'],
    ['app.kts', 'code'],
    ['app.swift', 'code'],
    ['lib.rs', 'code'],
    ['app.dart', 'code'],
    ['app.scala', 'code'],
    ['analise.r', 'code'],
    ['analise.m', 'code'],
    // Configuracao (dotfiles de nome inteiro)
    ['.editorconfig', 'config'],
    ['.gitignore', 'config'],
    ['.dockerignore', 'config'],
    // Planilhas / documentos
    ['dados.xlsb', 'sheet'],
    ['livro.pages', 'document'],
    ['arte.odg', 'document'],
    ['livro.epub', 'document'],
    ['livro.mobi', 'document'],
    ['livro.azw3', 'document'],
    // Executaveis
    ['pacote.msixbundle', 'executable'],
    ['pacote.appxbundle', 'executable'],
    // Fontes
    ['fonte.ttc', 'font'],
    ['fonte.pfb', 'font'],
    // Imagens
    ['foto.raw', 'image'],
    ['foto.cr2', 'image'],
    ['foto.nef', 'image'],
    ['foto.dng', 'image'],
    // Video
    ['clipe.m2ts', 'video'],
    ['clipe.3gp', 'video'],
    ['clipe.ogv', 'video'],
    // Audio
    ['faixa.aiff', 'audio'],
    ['faixa.aif', 'audio'],
    ['audiolivro.m4b', 'audio'],
    ['voz.amr', 'audio'],
    ['melodia.mid', 'audio'],
    ['melodia.midi', 'audio'],
  ])('classifica %s como %s', (nome, esperado) => {
    expect(fileKindOf(nome)).toBe(esperado);
  });
});

describe('fileKindOf: regressao das familias principais', () => {
  it.each([
    ['discovery.exe', 'executable'],
    ['manual.pdf', 'pdf'],
    ['pacote.zip', 'archive'],
    ['logs.db', 'database'],
    ['script.ps1', 'code'],
    ['relatorio.xlsx', 'sheet'],
    ['captura.png', 'image'],
    ['clipe.mp4', 'video'],
    ['faixa.mp3', 'audio'],
    ['fonte.ttf', 'font'],
    ['disco.iso', 'disk'],
    ['config.json', 'config'],
    ['installer.log', 'log'],
    ['notas.txt', 'text'],
    ['manual.docx', 'document'],
    ['slides.pptx', 'slide'],
  ])('mantem %s como %s', (nome, esperado) => {
    expect(fileKindOf(nome)).toBe(esperado);
  });
});

describe('fileKindOf: bordas de nome', () => {
  it('trata ausencia de extensao como arquivo generico', () => {
    expect(fileKindOf('SEMEXTENSAO')).toBe('file');
    expect(fileKindOf('sem-extensao')).toBe('file');
    expect(fileKindOf('leia-me')).toBe('file');
    expect(fileKindOf('docs/leia-me')).toBe('file');
  });

  it('trata string vazia / so espacos como arquivo generico', () => {
    expect(fileKindOf('')).toBe('file');
    expect(fileKindOf('   ')).toBe('file');
  });

  it('ignora espaco no fim do nome (bug do agente desktop)', () => {
    expect(extensionOf('arquivo.exe ')).toBe('exe');
    expect(fileKindOf('arquivo.exe ')).toBe('executable');
    expect(fileKindOf('pacote.zip  ')).toBe('archive');
    expect(fileKindOf('  script.ps1  ')).toBe('code');
  });

  it('ignora espaco no fim para nomes sem extensao', () => {
    expect(extensionOf('SEMEXTENSAO ')).toBe('');
    expect(fileKindOf('SEMEXTENSAO ')).toBe('file');
  });

  it('classifica dotfiles conhecidos como config e desconhecidos idem', () => {
    expect(fileKindOf('.gitignore')).toBe('config');
    expect(fileKindOf('.dockerignore')).toBe('config');
    expect(fileKindOf('.editorconfig')).toBe('config');
    expect(fileKindOf('.npmrc')).toBe('config');
    expect(fileKindOf('.env')).toBe('config');
  });

  it("mantem 'ts' como codigo (TypeScript), nao como video", () => {
    // A sigla colide: .ts e TypeScript e tambem MPEG transport stream. A
    // classificacao deliberada e 'code' (ver comentario em fileKind.ts);
    // .m2ts/.3gp/.ogv seguem como video.
    expect(fileKindOf('app.ts')).toBe('code');
    expect(fileKindOf('clipe.ts')).toBe('code');
    expect(fileKindOf('clipe.m2ts')).toBe('video');
  });

  it('nao confunde a extensao com o ponto do proprio dotfile', () => {
    expect(extensionOf('.gitignore')).toBe('gitignore');
    expect(fileKindOf('backup.gitignore')).toBe('file');
  });

  it('trata diretorio antes de qualquer extensao nova', () => {
    expect(fileKindOf('foto.cr2', true)).toBe('folder');
    expect(fileKindOf('.gitignore', true)).toBe('folder');
  });
});
