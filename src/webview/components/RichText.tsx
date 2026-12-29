import * as React from 'react';
import { useMemo } from 'react';
import { useGraphStore } from '../store/graphStore';
import { createTokenizer, defaultIssueLinks } from '../utils/richText';

/** Returns a function that renders commit messages with formatting, emoji and links. */
export function useRichText(): (text: string) => React.ReactNode {
  const settings = useGraphStore((s) => s.settings);
  const webUrl = useGraphStore((s) => s.repoState?.webUrl);
  return useMemo(() => {
    const tokenize = createTokenizer({
      markdown: settings.renderMarkdown,
      emoji: settings.renderEmoji,
      issueLinks: settings.issueLinks.length ? settings.issueLinks : defaultIssueLinks(webUrl),
    });
    return (text) =>
      tokenize(text).map((token, i) => {
        if (token.href) {
          return (
            <a key={i} href={token.href} title={token.href} onClick={(e) => e.stopPropagation()}>
              {token.text}
            </a>
          );
        }
        if (token.style === 'code') return <code key={i}>{token.text}</code>;
        if (token.style === 'bold') return <strong key={i}>{token.text}</strong>;
        if (token.style === 'italic') return <em key={i}>{token.text}</em>;
        return token.text;
      });
  }, [settings, webUrl]);
}
