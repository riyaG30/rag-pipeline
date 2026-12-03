import { buildContext } from "./buildContext.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { generateResponse } from "./generateResponse.js";
import { retrieveChunks } from "./retrieveChunks.js";
import { DEFAULT_QUERY } from "../config.js";

// Retrieval pipeline: embed query -> retrieve -> build context -> generate
const query = DEFAULT_QUERY;

// Stage 5: embed the query with the same model used at indexing time.
// The API takes an array, so we wrap the single query and take result [0]
const [embedding] = await createEmbeddings([query]);

// Stage 6: semantic search — top 5 chunks closest to the query vector
const relevantChunks = await retrieveChunks(embedding); // Dense retrivela, vector similarity search 


// get retrieved query search frm BM25
//RRF
// Stage 7: turn the chunks into one labeled context block
const context = await buildContext(relevantChunks);

// Stage 8: LLM answers strictly from that context
const response = await generateResponse(query, context);
console.log("RESPONSE:", response);
