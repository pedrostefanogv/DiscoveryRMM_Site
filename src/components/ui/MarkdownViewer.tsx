import { memo, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import type { Components } from 'react-markdown';
import toast from 'react-hot-toast';
import { useTheme } from '@/theme/ThemeContext';
import { kbUrlTransform } from '@/utils/kbImage';
import { KbMarkdownImage } from './KbMarkdownImage';
import { LazyMarkdown } from './LazyMarkdown';

interface MarkdownViewerProps {
  source: string;
  className?: string;
  /**
   * Quando presente, resolve imagens privadas `kbimage:` do artigo através da
   * API. Sem articleId o comportamento é idêntico ao anterior (tickets, loja,
   * relatórios continuam usando apenas URLs normais).
   */
  articleId?: string;
}

function CopyablePre({ children, ...props }: ComponentProps<'pre'>) {
  const preRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const text = preRef.current?.innerText ?? '';
    if (!text) return;
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      toast.success('Código copiado!');
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  return (
    <div className="group relative">
      <pre ref={preRef} {...props}>
        {children}
      </pre>
      <button
        type="button"
        onClick={handleCopy}
        className="absolute right-2 top-2 rounded-md border border-border/70 bg-surface/90 px-2 py-0.5 text-[11px] font-medium text-foreground opacity-0 transition-opacity hover:border-primary/60 group-hover:opacity-100 focus:opacity-100"
        aria-label="Copiar bloco de código"
      >
        {copied ? 'Copiado' : 'Copiar'}
      </button>
    </div>
  );
}

/**
 * Renderizador de Markdown leve (apenas visualização).
 * Substitui `MDEditor.Markdown`/`@uiw/react-markdown-preview` — o pacote
 * @uiw/react-md-editor (1.2 MB) só é carregado sob demanda no editor.
 * Segue o tema claro/escuro do projeto (como o editor).
 */
export const MarkdownViewer = memo(function MarkdownViewer({
  source,
  className,
  articleId,
}: MarkdownViewerProps) {
  const { mode } = useTheme();
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  const markdownComponents = useMemo<Components>(() => {
    const base: Components = {
      pre: (props: ComponentProps<'pre'>) => <CopyablePre {...props} />,
    };

    if (articleId) {
      base.img = ({ src, alt, title }: ComponentProps<'img'>) => (
        <KbMarkdownImage
          articleId={articleId}
          src={src}
          alt={alt}
          title={title}
        />
      );
    }

    return base;
  }, [articleId]);

  const handleContainerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === 'IMG') {
      const img = target as HTMLImageElement;
      if (img.currentSrc || img.src) {
        setLightbox({ src: img.currentSrc || img.src, alt: img.alt || 'Imagem' });
      }
    }
  };

  return (
    <>
      <div
        data-color-mode={mode}
        onClick={handleContainerClick}
        className={
          'wmde-markdown wmde-markdown-color prose max-w-none text-sm leading-relaxed '
          + '[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 '
          + '[&_strong]:font-semibold [&_strong]:text-foreground [&_em]:italic '
          + '[&_code]:rounded [&_code]:bg-surface-hover [&_code]:px-1 [&_code]:py-0.5 '
          + '[&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-black/30 [&_pre]:p-2 '
          + '[&_p]:m-0 [&_p+_p]:mt-2 '
          + '[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:my-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 '
          + '[&_h1]:m-0 [&_h1]:text-xl [&_h1]:font-bold [&_h1]:text-foreground '
          + '[&_h2]:m-0 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-foreground '
          + '[&_h3]:m-0 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-foreground '
          + '[&_hr]:my-3 [&_hr]:border-border '
          + '[&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-primary/40 [&_blockquote]:pl-3 [&_blockquote]:text-muted '
          + '[&_table]:my-2 [&_table]:w-full [&_table]:border-collapse '
          + '[&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-semibold '
          + '[&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1 '
          + '[&_img]:rounded-lg [&_img]:max-w-full [&_img]:cursor-zoom-in '
          + (className ?? '')
        }
      >
        <LazyMarkdown
          source={source}
          components={markdownComponents}
          urlTransform={articleId ? kbUrlTransform : undefined}
          fallback={<span className="text-xs text-muted">Carregando…</span>}
        />
      </div>

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.alt}
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
        >
          <button
            type="button"
            onClick={() => setLightbox(null)}
            aria-label="Fechar visualização da imagem"
            className="absolute right-4 top-4 rounded-lg bg-surface/90 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-surface"
          >
            Fechar (Esc)
          </button>
          <img
            src={lightbox.src}
            alt={lightbox.alt}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] max-w-[92vw] rounded-lg object-contain shadow-2xl"
          />
        </div>
      )}
    </>
  );
});
