// Reciprocal Rank Fusion (RRF) combines ranked results from multiple retrievers.
// A chunk gets a small score for each list it appears in:
//
//   score contribution = 1 / (c + rank)
//
// If the same chunk appears in both vector search and BM25, both contributions
// are added together, so agreement between retrievers pushes it higher.
export function rrf(resultLists, topK = 3) {
    // c is the standard RRF smoothing constant. It prevents top-ranked items
    // from dominating too aggressively; 60 is the commonly used default.
    const c = 60;
    const fused = new Map();

    // Process one retriever's ranked list at a time.
    for (const results of resultLists) {
        let rank = 0;

        for (const { payload } of results) {
            // chunkId is the shared identity created during indexing/BM25.
            // The fallback supports older indexed data that does not have it yet.
            const key = payload.chunkId ??
                payload.filePath + "#" + payload.paragraphIndex;

            // RRF ranks are 1-based: best result is rank 1, next is rank 2, etc.
            rank = rank + 1;

            if (!fused.has(key)) {
                fused.set(key, { payload, score: 0 });
            }

            // Add this retriever's contribution to the chunk's total fused score.
            fused.get(key).score += 1 / (c + rank);
        }
    }

    // Highest fused score first; keep only the requested number of chunks.
    return [...fused.values()]
        .sort((a, b) => b.score - a.score)
        .slice(0, topK);
}
