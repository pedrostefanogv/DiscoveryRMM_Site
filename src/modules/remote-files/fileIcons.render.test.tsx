import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FileIcon, fileVisual, parentVisual, KIND_VISUALS } from './fileIcons';

describe('FileIcon', () => {
  it('anuncia o tipo do arquivo via aria-label', () => {
    render(<FileIcon name="logs.db" />);
    expect(screen.getByRole('img', { name: 'Banco de dados' })).toBeTruthy();
  });

  it('usa o icone de pasta para diretorios e de pasta superior na linha ".."', () => {
    const { rerender } = render(<FileIcon name="qualquer.txt" isDir />);
    expect(screen.getByRole('img', { name: 'Pasta' })).toBeTruthy();

    rerender(<FileIcon parent />);
    expect(screen.getByRole('img', { name: 'Pasta superior' })).toBeTruthy();
  });

  it('ignora a extensao quando a entrada e diretorio', () => {
    render(<FileIcon name="pasta.zip" isDir />);
    expect(screen.getByRole('img', { name: 'Pasta' })).toBeTruthy();
  });

  it('adiciona o selo de atalho quando a entrada e link', () => {
    const { container } = render(<FileIcon name="atalho" isDir isLink />);
    // Icone principal + seta do atalho (a seta e aria-hidden).
    expect(container.querySelectorAll('svg').length).toBe(2);
  });

  it('nao adiciona selo em arquivo comum', () => {
    const { container } = render(<FileIcon name="comum.txt" />);
    expect(container.querySelectorAll('svg').length).toBe(1);
  });

  it('esmaece o icone e anuncia "(oculto)" para item oculto', () => {
    render(<FileIcon name="pasta-oculta" isDir isHidden />);
    const img = screen.getByRole('img', { name: 'Pasta (oculto)' });
    expect(img.className).toContain('opacity-40');
  });

  it('nao aplica opacidade em item visivel', () => {
    render(<FileIcon name="visivel.txt" />);
    const img = screen.getByRole('img', { name: 'Arquivo de texto' });
    expect(img.className).not.toContain('opacity-40');
  });
});

describe('fileVisual', () => {
  it('devolve icone, classe de cor e rotulo por familia', () => {
    expect(fileVisual('manual.pdf')).toEqual({
      icon: 'menu_book',
      className: 'text-rose-500',
      label: 'Documento PDF',
    });
    expect(fileVisual('logs.db')).toEqual({
      icon: 'database',
      className: 'text-cyan-500',
      label: 'Banco de dados',
    });
  });

  it('reaproveita o KIND_VISUALS de fileIcons', () => {
    expect(fileVisual('a.zip')).toBe(KIND_VISUALS.archive);
    expect(fileVisual('a.xyz')).toBe(KIND_VISUALS.file);
  });

  it('prioriza pasta quando isDir', () => {
    expect(fileVisual('pasta.zip', true)).toBe(KIND_VISUALS.folder);
  });

  it('cobre as extensoes novas', () => {
    expect(fileVisual('modulo.psd1').label).toBe('Script / codigo');
    expect(fileVisual('foto.cr2').label).toBe('Imagem');
    expect(fileVisual('clipe.m2ts').label).toBe('Video');
    expect(fileVisual('faixa.aiff').label).toBe('Audio');
    expect(fileVisual('livro.epub').label).toBe('Documento');
    expect(fileVisual('pacote.msixbundle').label).toBe('Executavel');
    expect(fileVisual('.gitignore').label).toBe('Configuracao');
    expect(fileVisual('dados.xlsb').label).toBe('Planilha');
  });

  it('expoe o visual da linha ".." separadamente', () => {
    expect(parentVisual()).toBe(KIND_VISUALS.parent);
  });
});

describe('FileIcon: tamanho', () => {
  it('sem a prop size continua exatamente 16px (h-4 w-4)', () => {
    const { container } = render(<FileIcon name="logs.db" />);
    const box = screen.getByRole('img', { name: 'Banco de dados' });
    expect(box.className).toContain('h-4');
    expect(box.className).toContain('w-4');
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('class')).toContain('h-4');
    expect(svg.getAttribute('class')).toContain('w-4');
  });

  it('renders the box with the requested size', () => {
    render(<FileIcon name="logs.db" size={20} />);
    const box = screen.getByRole('img', { name: 'Banco de dados' });
    expect(box.className).toContain('h-[20px]');
    expect(box.className).toContain('w-[20px]');
    expect(box.getAttribute('data-size')).toBe('20');
  });

  it('aplica o tamanho tambem ao icone interno', () => {
    const { container } = render(<FileIcon name="logs.db" size={32} />);
    const svg = container.querySelector('svg')!;
    expect(svg.getAttribute('class')).toContain('h-[32px]');
    expect(svg.getAttribute('class')).toContain('w-[32px]');
  });

  it('mantem as classes extras e a cor por tipo com size customizado', () => {
    render(<FileIcon name="manual.pdf" size={40} className="mr-2" />);
    const box = screen.getByRole('img', { name: 'Documento PDF' });
    expect(box.className).toContain('h-[40px]');
    expect(box.className).toContain('mr-2');
    expect(box.className).toContain('inline-flex');
  });

  it('continua usando o selo de atalho e o estado oculto com size customizado', () => {
    const { container } = render(<FileIcon name="atalho" isDir isLink isHidden size={22} />);
    const box = screen.getByRole('img', { name: 'Pasta (oculto)' });
    expect(box.className).toContain('opacity-40');
    expect(box.className).toContain('h-[22px]');
    expect(container.querySelectorAll('svg').length).toBe(2);
  });
});
