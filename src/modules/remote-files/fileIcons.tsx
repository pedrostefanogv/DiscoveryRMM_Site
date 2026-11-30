
import { Icon, type MaterialSymbolName } from '@/components/ui';
import { fileKindOf, type FileKind } from './fileKind';

export const KIND_VISUALS: Record<FileKind, { icon: MaterialSymbolName; className: string; label: string }> = {
  folder: { icon: "folder", className: 'text-amber-500', label: 'Pasta' },
  parent: { icon: "drive_folder_upload", className: 'text-muted', label: 'Pasta superior' },
  archive: { icon: "folder_zip", className: 'text-violet-500', label: 'Arquivo compactado' },
  database: { icon: "database", className: 'text-cyan-500', label: 'Banco de dados' },
  log: { icon: "article", className: 'text-sky-500', label: 'Arquivo de log' },
  text: { icon: "description", className: 'text-muted', label: 'Arquivo de texto' },
  code: { icon: "code", className: 'text-emerald-500', label: 'Script / codigo' },
  config: { icon: "settings", className: 'text-teal-500', label: 'Configuracao' },
  sheet: { icon: "table", className: 'text-green-500', label: 'Planilha' },
  document: { icon: "menu_book", className: 'text-blue-500', label: 'Documento' },
  pdf: { icon: "menu_book", className: 'text-rose-500', label: 'Documento PDF' },
  slide: { icon: "present_to_all", className: 'text-orange-500', label: 'Apresentacao' },
  image: { icon: "image", className: 'text-pink-500', label: 'Imagem' },
  video: { icon: "videocam", className: 'text-purple-500', label: 'Video' },
  audio: { icon: "music_note", className: 'text-fuchsia-500', label: 'Audio' },
  executable: { icon: "web_asset", className: 'text-orange-400', label: 'Executavel' },
  font: { icon: "description", className: 'text-indigo-500', label: 'Fonte' },
  disk: { icon: "storage", className: 'text-yellow-500', label: 'Imagem de disco' },
  binary: { icon: "code", className: 'text-red-500', label: 'Arquivo binario' },
  file: { icon: "draft", className: 'text-muted', label: 'Arquivo' },
};

/** Visual puro de um tipo de arquivo: sem JSX, reutilizavel por grades/miniaturas. */
export interface FileVisual {
  icon: MaterialSymbolName;
  className: string;
  label: string;
}

/** Tamanho padrao do FileIcon em px; mantem o h-4 w-4 historico. */
export const FILE_ICON_DEFAULT_SIZE = 16;

/**
 * Visual (icone + classe de cor + rotulo) derivado do nome, sem renderizar
 * nada. Use quando a grade precisa compor o proprio layout — so o glifo e a
 * cor — e reserve <FileIcon> para o item de lista completo (com role=img,
 * selo de atalho e estado "oculto").
 *
 * @param name Nome do arquivo; a extensao define a familia visual.
 * @param isDir Quando true, sempre devolve o visual de pasta.
 */
export function fileVisual(name: string, isDir = false): FileVisual {
  return KIND_VISUALS[fileKindOf(name, isDir)];
}

/**
 * Visual da linha ".." (pasta superior). Existe porque um arquivo chamado
 * ".." continua sendo um arquivo comum em fileVisual.
 */
export function parentVisual(): FileVisual {
  return KIND_VISUALS.parent;
}

interface FileIconProps {
  name?: string;
  isDir?: boolean;
  isLink?: boolean;
  /** Renderiza o icone de "pasta superior" (linha ..). */
  parent?: boolean;
  /** Esmaece o icone quando o item tem atributo HIDDEN no Windows. */
  isHidden?: boolean;
  /**
   * Lado do icone em px (padrao 16, o mesmo h-4 w-4 historico). A caixa e o
   * <Icon> interno crescem juntos, para o selo de atalho continuar ancorado
   * no canto do icone.
   */
  size?: number;
  className?: string;
}

/**
 * Icone com cor por tipo. Links ganham um selo de atalho no canto, no lugar do
 * antigo emoji colado ao nome. Itens ocultos ficam com opacidade reduzida e o
 * rotulo ganha o sufixo "(oculto)".
 *
 * O tamanho sai de classes Tailwind arbitrarias (h-[16px] w-[16px]) em vez de
 * style inline: e o padrao ja usado no projeto para medidas em px, mantem o
 * className montado em um unico lugar e deixa o tema/escala do Tailwind agir.
 * Com o default (16) as classes sao exatamente h-4 w-4, preservando o render
 * atual e os testes que conferem classes.
 */
export function FileIcon({
  name = '',
  isDir = false,
  isLink = false,
  parent = false,
  isHidden = false,
  size = FILE_ICON_DEFAULT_SIZE,
  className,
}: FileIconProps) {
  const visual = parent ? KIND_VISUALS.parent : fileVisual(name, isDir);
  const label = isHidden ? `${visual.label} (oculto)` : visual.label;
  const sizeClass = size === 16 ? 'h-4 w-4' : `h-[${size}px] w-[${size}px]`;
  return (
    <span
      className={'relative inline-flex shrink-0 items-center justify-center ' + sizeClass + ' ' + (isHidden ? 'opacity-40 ' : '') + (className ?? '')}
      title={label}
      aria-label={label}
      role="img"
      data-size={size}
    >
      <Icon name={visual.icon} className={sizeClass + ' ' + visual.className} aria-hidden="true" />
      {isLink && (
        <Icon name="arrow_outward"
          className="absolute -bottom-1 -right-1 h-2.5 w-2.5 rounded-full bg-surface text-accent"
          strokeWidth={2.5}
          aria-hidden="true"
        />
      )}
    </span>
  );
}

export default FileIcon;
