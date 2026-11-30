import { QdrantClient } from "@qdrant/js-client-rest";
import { randomUUID } from "crypto";
import dotenv from "dotenv";
dotenv.config();

if (!process.env.QDRANT_URL || !process.env.QDRANT_API_KEY) {
    throw new Error(
        "QDRANT_URL and QDRANT_API_KEY must be set. Add them to your .env file.",
    );
}

const qdrant = new QdrantClient({
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
});

// Ensure the "people" collection exists; size must match the embedding model
try {
    const collections = await qdrant.getCollections();
    const collectionExists = collections.collections.some(
        (collection) => collection.name === "people",
    );

    if (!collectionExists) {
        await qdrant.createCollection("people", {
            vectors: { size: 1536, distance: "Cosine" },
        });
    }
} catch (error) {
    throw new Error(
        `Failed to connect to Qdrant or create collection: ${error.message}`,
    );
}

// Stage 4: Store — upsert vectors + original text into Qdrant
export async function storeEmbeddings(filePath, chunks, embeddings) {
    if (!Array.isArray(chunks) || chunks.length === 0) {
        throw new Error("storeEmbeddings: chunks must be a non-empty array");
    }
    if (!Array.isArray(embeddings) || embeddings.length !== chunks.length) {
        throw new Error(
            `storeEmbeddings: embeddings count (${embeddings?.length ?? 0}) does not match chunks count (${chunks.length})`,
        );
    }

    // Each point: id + vector + payload (payload enables retrieval of raw text)
    // Sequential int ids -> re-running on the same file overwrites, no duplicates.
    // Alternative: id: randomUUID() — but that inserts fresh points every run,
    // so use it only if ids must be unique across different files/runs.
    const points = chunks.map((chunk, index) => ({
        id: randomUUID(), // or use index for sequential ids
        vector: embeddings[index],
        payload: { text: chunk, filePath: filePath, paragraphIndex: index },
    }));

    try {
        await qdrant.upsert("people", { points });
    } catch (error) {
        throw new Error(
            `Failed to upsert points into Qdrant: ${error.message}`,
        );
    }
}
