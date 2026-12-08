import { useEffect } from 'react';

/**
 * Names the browser tab after the open sheet. The browser offers this as the
 * file name when the sheet is saved as a PDF, so "Data sheet P-101" beats the
 * app's name on every file.
 */
export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = title;
    return () => { document.title = before; };
  }, [title]);
}
