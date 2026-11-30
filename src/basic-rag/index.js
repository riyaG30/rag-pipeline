import { chunkDocument } from "./chunking.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { loadDocuments } from "./loadDocument.js";
import { loadPdfDocument } from "./loadPdfDocument.js";
import { storeEmbeddings } from "./storeEmbeddings.js";

// Indexing pipeline: load -> chunk -> embed -> store
// DOC_MODE in .env selects the loader:
//   txt (default) -> original .txt pipeline, unchanged
//   pdf           -> page-aware PDF pipeline for season1.pdf
const DOC_MODE = process.env.DOC_MODE ?? "txt";

if (DOC_MODE === "pdf") {
    await indexPdf("./src/docs/season1.pdf");
} else {
    await indexDocument("./src/docs/ssr.txt");
    await indexDocument("./src/docs/srk.txt");
    await indexDocument("./src/docs/sam.txt");
}

// Original .txt pipeline
async function indexDocument(filePath) {
    try {
        const data = await loadDocuments(filePath);
        const chunks = chunkDocument(data);
        const embeddings = await createEmbeddings(chunks);
        await storeEmbeddings(filePath, chunks, embeddings);
    } catch (error) {
        console.error(`Indexing failed for ${filePath}:`, error.message);
        process.exitCode = 1;
    }
}

const MAX_CHUNK_CHARS = 1500; // pdf pages have no blank lines — split by size

// PDF path: chunk each page separately so every chunk keeps its page number
async function indexPdf(filePath) {
    try {
        const pages = await loadPdfDocument(filePath);

        const chunks = [];
        const chunkPages = []; // chunk i came from page chunkPages[i]
        for (const { page, text } of pages) {
            for (const chunk of splitBySize(text)) {
                chunks.push(chunk);
                chunkPages.push(page);
            }
        }

        const embeddings = await createEmbeddings(chunks);
        await storeEmbeddings(filePath, chunks, embeddings, chunkPages);
        console.log(`Indexed ${chunks.length} chunks from ${filePath}`);
    } catch (error) {
        console.error(`Indexing failed for ${filePath}:`, error.message);
        process.exitCode = 1;
    }
}

// Splits a long page string into <= MAX_CHUNK_CHARS pieces on ". " boundaries
function splitBySize(text) {
    const sentences = text.split(/(?<=\.)\s+/);
    const parts = [];
    let current = "";
    for (const sentence of sentences) {
        if (current && current.length + sentence.length > MAX_CHUNK_CHARS) {
            parts.push(current.trim());
            current = "";
        }
        current += sentence + " ";
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
}
