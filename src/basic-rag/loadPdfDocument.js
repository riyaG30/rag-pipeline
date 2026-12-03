import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

// PDF variant of Stage 1: returns [{ page, text }] — one entry per page,
// so chunks can carry a page number in their payload for better citations.
// Note: extracts the embedded text layer only — images/tables won't come
// through as text (captioning them is a possible v2).
export async function loadPdfDocument(filePath) {
    const data = new Uint8Array(await readFile(filePath));
    const loadingTask = getDocument({ data });

    try {
        const doc = await loadingTask.promise;
        const pages = [];

        for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
            const page = await doc.getPage(pageNum);
            const content = await page.getTextContent();
            const text = content.items
                .map((item) => item.str)
                .join(" ")
                .trim();
            if (text.length > 0) {
                pages.push({ page: pageNum, text });
            }
        }

        return pages;
    } finally {
        // pdfjs-dist exposes cleanup on the loading task, not on the document.
        await loadingTask.destroy();
    }
}
