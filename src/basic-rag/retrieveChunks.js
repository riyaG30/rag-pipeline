import { QdrantClient } from "@qdrant/js-client-rest";
import dotenv from "dotenv";
import { COLLECTION_NAME, RETRIEVAL_LIMIT } from "../config.js";

dotenv.config();

if (!process.env.QDRANT_URL || !process.env.QDRANT_API_KEY) {
    throw new Error(
        "QDRANT_URL and QDRANT_API_KEY must be set. Add them to your .env file.",
    );
}

// Same cluster we indexed into — search must hit the same collection
const qdrant = new QdrantClient({
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
});

// Stage 6: Retrieve — find the top-k chunks closest to the query vector
export async function retrieveChunks(embedding) {
    const results = await qdrant.query(COLLECTION_NAME, {
        query: embedding, // cosine similarity against stored vectors
        with_payload: true, // return the stored text + metadata too
        limit: RETRIEVAL_LIMIT, // top matching chunks
    });
    return results.points;
}
