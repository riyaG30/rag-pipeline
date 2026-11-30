import { buildContext } from "./buildContext.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { generateResponse } from "./generateResponse.js";
import { retrieveChunks } from "./retrieveChunks.js";
const query = "tell me first movie of salman khan";
const [embedding] = await createEmbeddings([query]);
// for open ai we send array of chunks/query so we are sending as an array with one element, and it returns array of embeddings, so we are destructuring it to get the first element

const relevantChunks = await retrieveChunks(embedding);

const context = await buildContext(relevantChunks);

const response = await generateResponse(query, context);
console.log("RESPONSE:", response);
