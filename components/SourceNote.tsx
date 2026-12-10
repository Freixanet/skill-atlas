import type { Link, LinkReference, Parent, Root } from 'mdast';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { getSourceLinkKey, getSourceLinkLabel, SourceLink } from './SourceLink';

function prepareNotes(primaryUrl: string | undefined, warningStart: number | undefined) {
  return function remarkSourceNotes() {
    return (root: Root) => {
      const seen = new Set(primaryUrl ? [getSourceLinkKey(primaryUrl)] : []);
      const definitions = new Map(root.children.flatMap(node => node.type === 'definition' ? [[node.identifier, node.url]] : []));
      const linksByLabel = new Map<string, (Link | LinkReference)[]>();

      function visit(parent: Parent) {
        const nodes = parent.children;
        for (let index = 0; index < nodes.length; index += 1) {
          const node = nodes[index];
          if (node.type !== 'link' && node.type !== 'linkReference') {
            if ('children' in node) visit(node);
            continue;
          }

          const before = nodes[index - 1];
          const after = nodes[index + 1];
          const wrapped = before?.type === 'text' && after?.type === 'text' && /\(\s*$/.test(before.value) && /^\s*\)/.test(after.value);
          if (wrapped) {
            before.value = before.value.replace(/\(\s*$/, '');
            after.value = after.value.replace(/^\s*\)/, '');
          }

          const href = node.type === 'link' ? node.url : definitions.get(node.identifier);
          if (!href) continue;
          const key = getSourceLinkKey(href);
          if (!key) continue;
          const [text] = node.children;
          const label = node.children.length === 1 && text.type === 'text' ? text.value : undefined;
          if (!seen.has(key)) {
            seen.add(key);
            if (label !== undefined) {
              const shortLabel = getSourceLinkLabel(label, href);
              const matches = linksByLabel.get(shortLabel) ?? [];
              matches.push(node);
              linksByLabel.set(shortLabel, matches);
            }
            continue;
          }

          const isAddress = label !== undefined && /^(?:https?:\/\/|www\.|[\w.-]+\.[a-z]{2,}(?:\/\S*)?$)/i.test(label.trim());
          const replacement = wrapped || isAddress ? [] : node.children;
          nodes.splice(index, 1, ...replacement);
          index += replacement.length - 1;
        }
      }

      visit(root);
      for (const [label, links] of linksByLabel) {
        if (links.length < 2) continue;
        links.forEach((link, index) => {
          link.children = [{ type: 'text', value: `${label} · ${index + 1}` }];
        });
      }
      if (warningStart === undefined) return;
      for (const note of root.children) {
        if ((note.position?.start.offset ?? -1) >= warningStart) {
          note.data = { ...note.data, hProperties: { className: ['text-amber-900'] } };
        }
      }
    };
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

export default function SourceNote({ scope, warning, primaryUrl }: { scope?: string; warning?: string; primaryUrl?: string }) {
  const scopeText = scope?.replace(/\s*\(B\d+(?:,\s*B\d+)*\)/g, '').replace(/\s+\./g, '.').trim() ?? '';
  const warningText = warning ? `Nota empírica. ${warning.trim()}` : '';
  const separator = scopeText && warningText ? '\n\n' : '';

  return (
    <div className="reading-text mt-1 text-slate-700 [&_p+p]:mt-1">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, prepareNotes(primaryUrl, warningText ? scopeText.length + separator.length : undefined)]}
        components={markdownComponents}
        skipHtml
        disallowedElements={['img']}
      >
        {scopeText + separator + warningText}
      </ReactMarkdown>
    </div>
  );
}
