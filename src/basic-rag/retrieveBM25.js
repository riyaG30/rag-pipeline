import { DOCUMENT_PATHS } from "../config.js";
import { chunkDocument } from "./chunking.js";
import { loadDocuments } from "./loadDocument.js";
import { tokenizeText } from "./tokenizeText.js";

// BM25 ranks documents/chunks using exact word matches.
// It does not use embeddings, semantic meaning, Qdrant, or OpenAI.
export async function retrieveBM25(query) {
    const chunks = [];

    // Step 1: Load every text file and split it into paragraph chunks.
    // Each chunk is stored in the same general shape as a vector-search result:
    // the payload contains the text and metadata, while tokens are used only
    // for BM25 scoring.
    for (const filePath of DOCUMENT_PATHS) {
        const paragraphs = chunkDocument(await loadDocuments(filePath));
        for (const [index, text] of paragraphs.entries()) {
            chunks.push({
                payload: {
                    text,
                    filePath,
                    paragraphIndex: index + 1,
                    chunkId: `${filePath}#${index + 1}`,
                },
                tokens: tokenizeText(text),
            });
        }
    }

    // Step 2: Tokenize the query and keep only unique query terms.
    // Example: "High school high" becomes ["high", "school"].
    // Duplicate query terms are removed because BM25 scores each distinct
    // query term once against every chunk.

    // For each query term - Query = "Refund recorded courses"

    const queryTerms = [...new Set(tokenizeText(query))];
    const N = chunks.length;

    // Step 3: Calculate inverse document frequency (idf) for each query term.
    //
    // df = document frequency: the number of chunks containing the term.
    // N  = total number of chunks in the corpus.
    //
    // Formula:
    // idf = ln(1 + (N - df + 0.5) / (df + 0.5))
    //
    // Rare terms get a higher idf because they are more specific.
    // Common terms get a lower idf because they appear in many chunks.
    const termWeights = queryTerms.map((term) => {
        const df = chunks.filter(({ tokens }) => tokens.includes(term)).length;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        return { term, idf };
    });

    // Step 4: Calculate the average document/chunk length (avgdl).
    // BM25 uses this value for length normalization so that longer chunks do
    // not rank higher only because they contain more words.

    // For each chunk - Length normalization + BM25 score

    const totalTokens = chunks.reduce(
        (sum, chunk) => chunk.tokens.length + sum,
        0,
    );
    const avgdl = totalTokens / chunks.length;

    // BM25 tuning constants:
    // k1 controls how quickly repeated occurrences of the same term saturate.
    // b controls how strongly chunk length affects the final score.
    const k1 = 1.2;
    const b = 0.75;

    // Step 5: Score every chunk by adding the BM25 contribution of each query term.
    //
    // For one query term, the formula is:
    //
    // score = idf * (tf * (k1 + 1)) /
    //         (tf + k1 * (1 - b + b * (d / avgdl)))
    //
    // tf = term frequency: how many times the term appears in this chunk.
    // d  = document length: the number of tokens in this chunk.
    const scoredChunks = chunks.map(({ payload, tokens }) => {
        let score = 0;
        for (const { term, idf } of termWeights) {
            const tf = tokens.filter((token) => token === term).length;
            const d = tokens.length;

            // lengthNorm becomes larger for long chunks and smaller for short chunks.
            // A larger value increases the denominator and reduces the score.
            const lengthNorm = 1 - b + b * (d / avgdl);
            score += (idf * (tf * (k1 + 1))) / (tf + k1 * lengthNorm);
        }
        return { payload, score };
    });

    // Step 6: Remove chunks with no matching terms, sort by highest score,
    // and return only the top 7 matches.
    return scoredChunks
        .filter(({ score }) => score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);
}
