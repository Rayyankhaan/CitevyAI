'use client';

import React from 'react';

function isSafeHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function renderInlineNodes(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex = /(\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|\*([^*]+)\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const key = `${keyPrefix}-${tokenIdx++}`;
    if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      if (isSafeHref(href)) {
        nodes.push(
          <a
            key={key}
            href={href}
            target={href.startsWith('http') ? '_blank' : undefined}
            rel={href.startsWith('http') ? 'noopener noreferrer nofollow' : undefined}
            className="text-[#8da6ff] underline hover:text-white"
          >
            {label}
          </a>
        );
      } else {
        nodes.push(<span key={key}>{label}</span>);
      }
    } else if (match[4] !== undefined) {
      nodes.push(
        <strong key={key} className="font-semibold text-[var(--text)]">
          {match[4]}
        </strong>
      );
    } else if (match[5] !== undefined) {
      nodes.push(
        <code
          key={key}
          className="px-1.5 py-0.5 rounded bg-[var(--elevated)] border border-[var(--line)] font-mono text-[11px] text-[#8da6ff]"
        >
          {match[5]}
        </code>
      );
    } else if (match[6] !== undefined) {
      nodes.push(
        <em key={key} className="italic">
          {match[6]}
        </em>
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

export const SafeMarkdownPreview: React.FC<{ markdown: string }> = ({ markdown }) => {
  if (!markdown.trim()) {
    return (
      <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-6 text-[12.5px] text-[var(--muted-2)]">
        No draft content to preview yet.
      </div>
    );
  }

  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    // Fenced code blocks
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      const startIdx = idx;
      idx += 1;
      while (idx < lines.length && !lines[idx].trim().startsWith('```')) {
        codeLines.push(lines[idx]);
        idx += 1;
      }
      if (idx < lines.length) idx += 1;
      blocks.push(
        <pre
          key={`code-${startIdx}`}
          className="rounded-xl border border-[var(--line)] bg-[#060913] p-3.5 overflow-x-auto font-mono text-[11.5px] text-[#cbd5e1] leading-relaxed"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith('### ')) {
      blocks.push(
        <h3 key={`h3-${idx}`} className="text-[14.5px] font-semibold text-[var(--text)] pt-2">
          {renderInlineNodes(trimmed.slice(4), `h3-${idx}`)}
        </h3>
      );
      idx += 1;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push(
        <h2
          key={`h2-${idx}`}
          className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--text)] pt-3 border-t border-[var(--line)]"
        >
          {renderInlineNodes(trimmed.slice(3), `h2-${idx}`)}
        </h2>
      );
      idx += 1;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push(
        <h1 key={`h1-${idx}`} className="text-[20px] font-semibold tracking-[-0.025em] text-[var(--text)]">
          {renderInlineNodes(trimmed.slice(2), `h1-${idx}`)}
        </h1>
      );
      idx += 1;
      continue;
    }

    // Blockquotes
    if (trimmed.startsWith('> ')) {
      blocks.push(
        <blockquote
          key={`bq-${idx}`}
          className="pl-3.5 py-1 border-l-2 border-[#5278ff] text-[12.5px] text-[var(--muted)] italic"
        >
          {renderInlineNodes(trimmed.slice(2), `bq-${idx}`)}
        </blockquote>
      );
      idx += 1;
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      const startIdx = idx;
      while (idx < lines.length && /^[-*]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^[-*]\s+/, ''));
        idx += 1;
      }
      blocks.push(
        <ul key={`ul-${startIdx}`} className="list-disc pl-5 space-y-1 text-[13px] text-[var(--text)] leading-relaxed">
          {items.map((item, li) => (
            <li key={`li-${startIdx}-${li}`}>{renderInlineNodes(item, `ul-${startIdx}-${li}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      const startIdx = idx;
      while (idx < lines.length && /^\d+\.\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^\d+\.\s+/, ''));
        idx += 1;
      }
      blocks.push(
        <ol key={`ol-${startIdx}`} className="list-decimal pl-5 space-y-1 text-[13px] text-[var(--text)] leading-relaxed">
          {items.map((item, li) => (
            <li key={`oli-${startIdx}-${li}`}>{renderInlineNodes(item, `ol-${startIdx}-${li}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [trimmed];
    const startIdx = idx;
    idx += 1;
    while (
      idx < lines.length &&
      lines[idx].trim() &&
      !lines[idx].trim().startsWith('#') &&
      !lines[idx].trim().startsWith('```') &&
      !lines[idx].trim().startsWith('> ') &&
      !/^[-*]\s+/.test(lines[idx].trim()) &&
      !/^\d+\.\s+/.test(lines[idx].trim())
    ) {
      paraLines.push(lines[idx].trim());
      idx += 1;
    }
    blocks.push(
      <p key={`p-${startIdx}`} className="text-[13px] text-[var(--text)] leading-relaxed">
        {renderInlineNodes(paraLines.join(' '), `p-${startIdx}`)}
      </p>
    );
  }

  return (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--glass)] p-5 flex flex-col gap-3 max-h-[460px] overflow-y-auto">
      {blocks}
    </div>
  );
};
