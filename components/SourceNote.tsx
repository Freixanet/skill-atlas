import type { Parent } from 'mdast';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getSourceLinkLabel, SourceLink } from './SourceLink';

function removeLinkParentheses() {
  return function visit(parent: Parent) {
    parent.children.forEach((node, index, siblings) => {
      if ('children' in node) visit(node);
      if (node.type !== 'link' && node.type !== 'linkReference') return;

      const before = siblings[index - 1];
      const after = siblings[index + 1];
      if (before?.type === 'text' && after?.type === 'text' && /\(\s*$/.test(before.value) && /^\s*\)/.test(after.value)) {
        before.value = before.value.replace(/\(\s*$/, '');
        after.value = after.value.replace(/^\s*\)/, '');
      }
    });
  };
}

const markdownComponents: Components = {
  a({ href, children }) {
    if (!href || !/^https?:\/\//i.test(href)) return <>{children}</>;
    const label = typeof children === 'string' || children == null
      ? getSourceLinkLabel(children ?? '', href)
      : children;
    return <SourceLink href={href} label={label} />;
  },
};

export default function SourceNote({ text, className }: { text: string; className: string }) {
  return (
    <div className={`reading-text mt-1 [&_p+p]:mt-2 ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm, removeLinkParentheses]} components={markdownComponents} skipHtml disallowedElements={['img']}>
        {text}
      </ReactMarkdown>
    </div>
  );
}
