import { chunkDocument } from "./chunking.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { loadDocuments } from "./loadDocument.js";
import { storeEmbeddings } from "./storeEmbeddings.js";

// Indexing pipeline: load -> chunk -> embed -> store

await indexDocument("./src/docs/ssr.txt");
await indexDocument("./src/docs/srk.txt");
await indexDocument("./src/docs/sam.txt");

async function indexDocument(filePath) {
    try {
        const data = await loadDocuments(filePath);

        const chunks = chunkDocument(data);

        const embeddings = await createEmbeddings(chunks);

        await storeEmbeddings(filePath, chunks, embeddings);
    } catch (error) {
        console.error("Indexing failed:", error.message);
        process.exitCode = 1;
    }
}
