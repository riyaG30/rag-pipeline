import { QdrantClient } from "@qdrant/js-client-rest";
import dotenv from "dotenv";
dotenv.config();
const qdrant = new QdrantClient({
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
});
const collections = await qdrant.getCollections();
const collectionExists = collections.collections.some(
    (collection) => collection.name === "people",
);

if (!collectionExists) {
    await qdrant.createCollection("people", {
        vectors: { size: 1536, distance: "Cosine" },
    });
}
export async function storeEmbeddings(filePath, chunks, embeddings) {
    const points = chunks.map((chunk, index) => ({
        id: index,
        vector: embeddings[index],
        payload: { text: chunk, filePath: filePath, paragraphIndex: index },
    }));

    await qdrant.upsert("people", { points });
}
