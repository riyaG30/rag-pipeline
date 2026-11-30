export async function buildContext(chunks) {
    return chunks
        .map((chunk, index) => {
            const { text, filePath, paragraphIndex } = chunk.payload;
            return `File : ${filePath} - Paragraph ${paragraphIndex ?? index + 1} : ${text}`;
        })
        .join("\n\n");
}

// CONTEXT WILL BE OF THIS FORMAT -
// File : sam.txt - Paragraph 1 : Sam Altman was born on April 22, 1985, in Chicago, Illinois, USA.....
// File : sam.txt - Paragraph 8 : He is an American entrepreneur, investor, and programmer. ....
