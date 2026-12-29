import type { IssueLink } from '../../shared/messages';
import { replaceEmoji } from './emoji';

export interface TextToken {
  text: string;
  style?: 'bold' | 'italic' | 'code';
  href?: string;
}

export interface RichTextOptions {
  markdown: boolean;
  emoji: boolean;
  issueLinks: IssueLink[];
}

/** Links `#123` to the issue tracker of well-known hosts. */
export function defaultIssueLinks(webUrl: string | undefined): IssueLink[] {
  if (!webUrl) return [];
  const { hostname } = new URL(webUrl);
  const path = hostname.includes('gitlab') ? '/-/issues/' : /github|bitbucket/.test(hostname) ? '/issues/' : undefined;
  return path ? [{ pattern: '(?<![\\w/&])#(\\d+)\\b', url: `${webUrl}${path}$1` }] : [];
}

interface Matcher {
  regex: RegExp;
  toToken(match: RegExpExecArray): TextToken;
}

const url: Matcher = {
  regex: /https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}]/,
  toToken: ([text]) => ({ text, href: text }),
};

const markdown: Matcher[] = [
  { regex: /`([^`\n]+)`/, toToken: (m) => ({ text: m[1], style: 'code' }) },
  { regex: /\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*/, toToken: (m) => ({ text: m[1], style: 'bold' }) },
  { regex: /(?<![\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?![\w*])/, toToken: (m) => ({ text: m[1], style: 'italic' }) },
  { regex: /(?<!\w)_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/, toToken: (m) => ({ text: m[1], style: 'italic' }) },
];

function issueMatchers(links: IssueLink[]): Matcher[] {
  return links.flatMap((link) => {
    try {
      const regex = new RegExp(link.pattern);
      return [
        {
          regex,
          toToken: (match: RegExpExecArray): TextToken => {
            const href = link.url.replace(/\$(\d)/g, (_, n: string) => encodeURIComponent(match[Number(n)] ?? ''));
            // Settings can come from a shared workspace: only ever produce web links.
            return /^https?:\/\//i.test(href) ? { text: match[0], href } : { text: match[0] };
          },
        },
      ];
    } catch {
      // An invalid pattern in the settings links nothing.
      return [];
    }
  });
}

/** Creates a function that splits commit messages into styled pieces and links. */
export function createTokenizer(options: RichTextOptions): (text: string) => TextToken[] {
  const matchers = [...(options.markdown ? markdown : []), url, ...issueMatchers(options.issueLinks)];
  const plain = (text: string): TextToken => ({ text: options.emoji ? replaceEmoji(text) : text });

  return (text) => {
    const tokens: TextToken[] = [];
    let rest = text;
    while (rest) {
      let first: { match: RegExpExecArray; matcher: Matcher } | undefined;
      for (const matcher of matchers) {
        const match = matcher.regex.exec(rest);
        if (match?.[0] && (!first || match.index < first.match.index)) first = { match, matcher };
      }
      if (!first) break;
      const { match, matcher } = first;
      if (match.index > 0) tokens.push(plain(rest.slice(0, match.index)));
      tokens.push(matcher.toToken(match));
      rest = rest.slice(match.index + match[0].length);
    }
    if (rest) tokens.push(plain(rest));
    return tokens;
  };
}
