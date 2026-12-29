// Readable as lines on light and dark themes, and behind white label text.
const defaultPalette: string[] = [
  '#2f81f7',
  '#d1477a',
  '#2e9e44',
  '#a371f7',
  '#d9691c',
  '#1a9ba8',
  '#e5484d',
  '#a98307',
  '#6e7bdc',
  '#4f8f6b',
  '#b8599e',
  '#a8693f',
];

let palette = defaultPalette;

/** Uses the given colours, or the built-in ones when there are none. */
export function setPalette(colors: string[]): void {
  palette = colors.length ? colors : defaultPalette;
}

export function paletteColor(index: number): string {
  return palette[index % palette.length];
}

export function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/** Stable colour for a branch whose commits are not loaded, so it has no lane yet. */
export function getBranchColor(branchName: string): string {
  return paletteColor(hashString(branchName));
}
