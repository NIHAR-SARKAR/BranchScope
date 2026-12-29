const fallbacks: Record<string, string> = {
  '--vscode-editor-background': '#1e1e1e',
  '--vscode-focusBorder': '#007fd4',
};

const cache = new Map<string, string>();

/** Canvas cannot use CSS variables, so look up their current value. */
export function resolveThemeColor(variable: string): string {
  let value = cache.get(variable);
  if (!value) {
    value =
      getComputedStyle(document.documentElement).getPropertyValue(variable).trim() || fallbacks[variable] || '#cccccc';
    cache.set(variable, value);
  }
  return value;
}

export function clearThemeColorCache(): void {
  cache.clear();
}
