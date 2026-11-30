import { buildContext } from "./buildContext.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { generateResponse } from "./generateResponse.js";
import { retrieveChunks } from "./retrieveChunks.js";
// Retrieval pipeline: embed query -> retrieve -> build context -> generate
const query = "tell me first movie of salman khan";

// Stage 5: embed the query with the same model used at indexing time.
// API takes an array, so wrap the single query and destructure result [0]
const [embedding] = await createEmbeddings([query]);

const relevantChunks = await retrieveChunks(embedding);

const context = await buildContext(relevantChunks);

const response = await generateResponse(query, context);
console.log("RESPONSE:", response);
