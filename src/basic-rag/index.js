import { chunkDocument } from "./chunking.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { loadDocuments } from "./loadDocument.js";
import { storeEmbeddings } from "./storeEmbeddings.js";

// Indexing pipeline: load -> chunk -> embed -> store
const filePath = "./src/docs/sam.txt";

try {
    const data = await loadDocuments(filePath);
    console.log(data);

    const chunks = chunkDocument(data);
    console.log(chunks);

    const embeddings = await createEmbeddings(chunks);
    console.log(embeddings);

    await storeEmbeddings(filePath, chunks, embeddings);
    console.log(`Stored ${chunks.length} chunks in Qdrant.`);
} catch (error) {
    console.error("Indexing failed:", error.message);
    process.exitCode = 1;
}
