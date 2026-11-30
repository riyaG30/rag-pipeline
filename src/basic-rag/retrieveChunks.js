import { QdrantClient } from "@qdrant/js-client-rest";
import dotenv from "dotenv";

// Load QDRANT_URL and QDRANT_API_KEY from the .env file into process.env
dotenv.config();

// Connect to the same Qdrant Cloud cluster we indexed into
const qdrant = new QdrantClient({
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
});

export async function retrieveChunks(embedding) {
    const results = await qdrant.query("people", {
        query: embedding, // the query vector we want to find similar items for
        with_payload: true,
        limit: 5, // return the top 5 most similar items
    });
    return results.points;
}
