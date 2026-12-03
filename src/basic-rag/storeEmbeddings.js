import { QdrantClient } from "@qdrant/js-client-rest";
import { createHash } from "node:crypto";
import dotenv from "dotenv";
import {
    COLLECTION_NAME,
    VECTOR_DIMENSION,
    VECTOR_DISTANCE,
} from "../config.js";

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

// Ensure the configured collection exists; vector size must match the embedding model
try {
    const collections = await qdrant.getCollections();
    const collectionExists = collections.collections.some(
        (collection) => collection.name === COLLECTION_NAME,
    );

    if (!collectionExists) {
        await qdrant.createCollection(COLLECTION_NAME, {
            vectors: { size: VECTOR_DIMENSION, distance: VECTOR_DISTANCE },
        });
    }
} catch (error) {
    throw new Error(
        `Failed to connect to Qdrant or create collection: ${error.message}`,
    );
}

// Stage 4: Store — upsert vectors + original text into Qdrant
// `pages` (optional) maps chunk index -> source page number, for PDFs
export async function storeEmbeddings(filePath, chunks, embeddings, pages = []) {
    if (!Array.isArray(chunks) || chunks.length === 0) {
        throw new Error("storeEmbeddings: chunks must be a non-empty array");
    }
    if (!Array.isArray(embeddings) || embeddings.length !== chunks.length) {
        throw new Error(
            `storeEmbeddings: embeddings count (${embeddings?.length ?? 0}) does not match chunks count (${chunks.length})`,
        );
    }

    // Each point: stable id + vector + payload. The id is derived from chunkId,
    // so re-indexing overwrites the same chunk instead of creating duplicates.
    const points = chunks.map((chunk, index) => {
        const chunkId = `${filePath}#${index + 1}`;

        return {
            id: createStableUuid(chunkId),
            vector: embeddings[index],
            payload: {
                text: chunk,
                filePath: filePath,
                paragraphIndex: index + 1,
                chunkId,
                ...(pages[index] != null && { page: pages[index] }),
            },
        };
    });

    try {
        await qdrant.upsert(COLLECTION_NAME, { points });
    } catch (error) {
        throw new Error(
            `Failed to upsert points into Qdrant: ${error.message}`,
        );
    }
}

// Converts a chunkId into a deterministic UUID-shaped string.
// Same input always produces the same id, which makes Qdrant upsert idempotent.
function createStableUuid(value) {
    const hash = createHash("sha256").update(value).digest("hex");

    return [
        hash.slice(0, 8),
        hash.slice(8, 12),
        `5${hash.slice(13, 16)}`,
        `8${hash.slice(17, 20)}`,
        hash.slice(20, 32),
    ].join("-");
}
