import { useEffect, useState } from 'react';
import { clearThemeColorCache } from '../utils/themeColors';

/** Changes with the colour theme, so that canvases know when to redraw. */
export function useThemeVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    // VS Code updates these attributes when the theme changes.
    const observer = new MutationObserver(() => {
      clearThemeColorCache();
      setVersion((v) => v + 1);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-vscode-theme-id'] });
    return () => observer.disconnect();
  }, []);
  return version;
}
