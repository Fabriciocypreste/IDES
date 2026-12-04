import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|@[a-zA-Z0-9À-ÿ_-]+)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold text-text-primary">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-bg-primary border border-border-subtle font-mono text-[12px] text-accent-light"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-text-secondary">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('@') && part.length > 1) {
      return (
        <span key={idx} className="font-medium text-accent-light">
          {part}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const isDiff = language === 'diff';

  const handleCopy = () => {
    navigator.clipboard?.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-2.5 rounded-lg border border-border-subtle bg-bg-primary overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle bg-bg-secondary text-xs text-text-secondary">
        <span className="font-mono">{language || 'text'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
          aria-label="Copiar código"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-status-success" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
      </div>
      <pre className="p-3 overflow-x-auto font-mono text-[12.5px] leading-relaxed">
        {isDiff
          ? code.split('\n').map((line, i) => {
              const cls = line.startsWith('+')
                ? 'text-status-success bg-status-success/10 block px-1.5 -mx-1.5'
                : line.startsWith('-')
                  ? 'text-status-error bg-status-error/10 block px-1.5 -mx-1.5'
                  : line.startsWith('@@')
                    ? 'text-accent-light block'
                    : 'text-text-secondary block';
              return (
                <span key={i} className={cls}>
                  {line}
                </span>
              );
            })
          : code}
      </pre>
    </div>
  );
}

/**
 * Safe React Markdown renderer (no dangerouslySetInnerHTML).
 * Supports headings, tables, fenced code/diff blocks, lists, blockquotes, and @mentions.
 */
export function MarkdownRenderer({ content }: { content: string }) {
  const blocks: React.ReactNode[] = [];
  const lines = content.split('\n');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push(<CodeBlock key={`code-${i}`} language={lang} code={codeLines.join('\n')} />);
      continue;
    }

    // Markdown table
    if (line.trim().startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i++;
      }
      const parseRow = (row: string) =>
        row
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseRow(tableLines[0]);
      const bodyRows = tableLines.slice(2).map(parseRow);
      blocks.push(
        <div key={`tbl-${i}`} className="my-2.5 overflow-x-auto rounded-lg border border-border-subtle">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-bg-primary text-text-secondary border-b border-border-subtle">
              <tr>
                {headers.map((h, hi) => (
                  <th key={hi} className="px-3 py-2 font-medium whitespace-nowrap">
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {bodyRows.map((row, ri) => (
                <tr key={ri} className="hover:bg-surface/60 transition-colors">
                  {row.map((cell, ci) => (
                    <td key={ci} className="px-3 py-2 text-text-primary align-top">
                      {renderInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    if (line.startsWith('### ')) {
      blocks.push(
        <h4 key={`h4-${i}`} className="text-sm font-semibold text-text-primary mt-2 mb-1.5">
          {renderInline(line.slice(4))}
        </h4>
      );
      i++;
      continue;
    }
    if (line.startsWith('## ')) {
      blocks.push(
        <h3 key={`h3-${i}`} className="text-[15px] font-semibold text-text-primary mt-2.5 mb-1.5">
          {renderInline(line.slice(3))}
        </h3>
      );
      i++;
      continue;
    }

    // Blockquote (subtle surface background, no thick left border)
    if (line.startsWith('> ')) {
      blocks.push(
        <p key={`bq-${i}`} className="my-2 px-3 py-2 rounded-md bg-bg-primary/70 border border-border-subtle text-xs text-text-secondary">
          {renderInline(line.slice(2))}
        </p>
      );
      i++;
      continue;
    }

    // Lists
    if (/^(\s*[-*]|\s*\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      const isOrdered = /^\s*\d+\./.test(line);
      while (i < lines.length && /^(\s*[-*]|\s*\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^(\s*[-*]|\s*\d+\.)\s+/, ''));
        i++;
      }
      const ListTag = isOrdered ? 'ol' : 'ul';
      blocks.push(
        <ListTag
          key={`list-${i}`}
          className={`my-1.5 space-y-1 pl-5 text-sm text-text-primary ${isOrdered ? 'list-decimal' : 'list-disc'}`}
        >
          {items.map((item, idx) => (
            <li key={idx} className="leading-relaxed">
              {renderInline(item)}
            </li>
          ))}
        </ListTag>
      );
      continue;
    }

    // Empty line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={`p-${i}`} className="text-sm leading-relaxed text-text-primary my-1.5">
        {renderInline(line)}
      </p>
    );
    i++;
  }

  return <div className="space-y-1">{blocks}</div>;
}
