// Stage 2: Chunk — split text on blank lines, one paragraph per chunk
export function chunkDocument(text) {
    if (typeof text !== "string") {
        throw new TypeError("chunkDocument: expected a string");
    }
    const chunks = text
        .trim()
        .split("\n\n")
        .map((chunk) => chunk.trim())
        .filter((chunk) => chunk.length > 0);
    if (chunks.length === 0) {
        throw new Error("chunkDocument: document produced no chunks (empty input?)");
    }
    return chunks;
}
