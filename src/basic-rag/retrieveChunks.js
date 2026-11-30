import { QdrantClient } from "@qdrant/js-client-rest";
import dotenv from "dotenv";

// Load QDRANT_URL and QDRANT_API_KEY from the .env file into process.env
dotenv.config();

// Connect to the same Qdrant Cloud cluster we indexed into
const qdrant = new QdrantClient({
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
});

// Stage 6: Retrieve — find the top-k chunks closest to the query vector
export async function retrieveChunks(embedding) {
    const results = await qdrant.query("people", {
        query: embedding, // cosine similarity against stored vectors
        with_payload: true, // return the stored text + metadata too
        limit: 5, // top 5 most similar chunks
    });
    return results.points;
}
