// Warns before unsaved boxes are lost: closing the tab, the app menu, links and this page's sections.
import { useEffect } from 'react';

export const UNSAVED_TEXT = 'You have unsaved changes on this page. Leave without saving them?';

export function useUnsavedWarning(dirty, guardRef) {
  useEffect(() => {
    if (!dirty) return undefined;
    const ask = () => window.confirm(UNSAVED_TEXT);
    const unload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    // Capture phase: the app's own menu buttons never see a cancelled click.
    const click = (e) => {
      const leaving = e.target.closest?.('a[href]:not([download]):not([target="_blank"]), .nav-item');
      if (leaving && !ask()) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    if (guardRef) guardRef.current = ask;
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => {
      if (guardRef) guardRef.current = null;
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty, guardRef]);
}
