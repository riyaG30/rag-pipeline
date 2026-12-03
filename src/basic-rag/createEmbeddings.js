import OpenAI from "openai";
import "dotenv/config";
import { EMBEDDING_MODEL_NAME, VECTOR_DIMENSION } from "../config.js";

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
});

// Stage 3: Embed — OpenAI accepts an array of strings and returns one
// embedding per input string in the same order.
export async function createEmbeddings(chunks) {
    const embeddings = await openai.embeddings.create({
        model: EMBEDDING_MODEL_NAME,
        input: chunks,
        dimensions: VECTOR_DIMENSION,
        encoding_format: "float",
    });

    // Keep only the numeric vectors; the pipeline stores text separately.
    return embeddings.data.map((item) => item.embedding);
}
