// Readable as lines on light and dark themes.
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

/** How bright a colour looks, from 0 to 1, as defined by WCAG. */
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const backgrounds = new Map<string, string>();

/** The colour, made just dark enough for small white text on it to be readable. */
export function textBackground(color: string): string {
  let result = backgrounds.get(color);
  if (!result) {
    let rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    // 4.5:1 is the contrast that WCAG asks for.
    while (1.05 / (luminance(rgb) + 0.05) < 4.5) rgb = rgb.map((c) => Math.floor(c * 0.97));
    result = `rgb(${rgb.join(', ')})`;
    backgrounds.set(color, result);
  }
  return result;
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
