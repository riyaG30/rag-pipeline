import dotenv from "dotenv";
import OpenAI from "openai";
import {
    EMBEDDING_BATCH_SIZE,
    EMBEDDING_MODEL_NAME,
    VECTOR_DIMENSION,
} from "../config.js";

dotenv.config();

// Fail fast on missing config
if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not set. Add it to your .env file.");
}

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

// Stage 3: Embed — convert each chunk into a 1536-dim vector.
// Sends chunks in batches of 100; results are concatenated in input order.
export async function createEmbeddings(arrayOfChunks) {
    if (!Array.isArray(arrayOfChunks) || arrayOfChunks.length === 0) {
        throw new Error("createEmbeddings: arrayOfChunks must be a non-empty array");
    }
    // Split into batches and embed them in parallel; concat keeps input order
    const batches = [];
    for (let i = 0; i < arrayOfChunks.length; i += EMBEDDING_BATCH_SIZE) {
        batches.push(arrayOfChunks.slice(i, i + EMBEDDING_BATCH_SIZE));
    }
    const results = await Promise.all(batches.map(embedBatch));
    return results.flat();
}

async function embedBatch(batch) {
    try {
        const embeddings = await openai.embeddings.create({
            model: EMBEDDING_MODEL_NAME,
            // Batch input: the API takes an array of strings, embeds each one
            // server-side, and returns one vector per chunk in the same order
            input: batch,
            dimensions: VECTOR_DIMENSION,
            encoding_format: "float",
        });
        // response order matches input order; extract just the vectors
        return embeddings.data.map((item) => item.embedding);
    } catch (error) {
        if (error instanceof OpenAI.APIError) {
            throw new Error(
                `OpenAI embeddings request failed (${error.status}): ${error.message}`,
            );
        }
        throw new Error(`OpenAI embeddings request failed: ${error.message}`);
    }
}
