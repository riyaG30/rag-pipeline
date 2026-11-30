// Stage 7: Build context — format retrieved payloads into one text block
// with source labels so the LLM can cite where each fact came from.
//
// Output looks like:
//   File : sam.txt - Paragraph 1 : Sam Altman was born on April 22, 1985...
//   File : season1.pdf - Page 12 : Gradient descent works by...
export async function buildContext(chunks) {
    return chunks
        .map((chunk, index) => {
            const { text, filePath, paragraphIndex, page } = chunk.payload;
            // PDF chunks carry a page number; .txt chunks use paragraphIndex
            const location =
                page != null
                    ? `Page ${page}`
                    : `Paragraph ${paragraphIndex ?? index + 1}`;
            return `File : ${filePath} - ${location} : ${text}`;
        })
        .join("\n\n");
}
