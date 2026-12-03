import { DEFAULT_QUERY } from "../config.js";
import { buildContext } from "./buildContext.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { generateResponse } from "./generateResponse.js";
import { retrieveBM25 } from "./retrieveBM25.js";
import { retrieveChunks } from "./retrieveChunks.js";
import { rrf } from "./rrf.js";

// Retrieval pipeline: embed query -> hybrid retrieve -> fuse -> build context -> generate
const query = DEFAULT_QUERY;

// Stage 5: embed the query with the same model used at indexing time.
// The API takes an array, so we wrap the single query and take result [0]
const [embedding] = await createEmbeddings([query]);

// Stage 6: run dense vector search and BM25 keyword search in parallel
const [vectorChunks, bm25Chunks] = await Promise.all([
    retrieveChunks(embedding),
    retrieveBM25(query),
]);

// Reciprocal Rank Fusion merges overlapping chunks and orders the final top-k list.
const relevantChunks = rrf([vectorChunks, bm25Chunks], 3);

// Stage 7: turn the chunks into one labeled context block
const context = buildContext(relevantChunks);

// Stage 8: LLM answers strictly from that context
const response = await generateResponse(query, context);
console.log("RESPONSE:", response);
