import { chunkDocument } from "./chunking.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { loadDocuments } from "./loadDocument.js";
import { loadPdfDocument } from "./loadPdfDocument.js";
import { storeEmbeddings } from "./storeEmbeddings.js";
import {
    DEFAULT_DOC_MODE,
    DOCUMENT_PATHS,
    MAX_CHUNK_CHARS,
    PDF_DOCUMENT_PATH,
} from "../config.js";

// Indexing pipeline: load -> chunk -> embed -> store
// DOC_MODE in .env selects the loader:
//   txt (default) -> original .txt pipeline, unchanged
//   pdf           -> page-aware PDF pipeline for season1.pdf
const DOC_MODE = process.env.DOC_MODE ?? DEFAULT_DOC_MODE;

if (DOC_MODE === "pdf") {
    await indexPdf(PDF_DOCUMENT_PATH);
} else {
    for (const filePath of DOCUMENT_PATHS) {
        await indexDocument(filePath);
    }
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

// Splits a long page string into configured-size pieces on ". " boundaries.
// If a piece is still too long, splitLargePiece falls back to word/character
// splitting so tables, slides, or long sentences cannot exceed the limit.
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

    return parts.flatMap((part) =>
        part.length <= MAX_CHUNK_CHARS ? [part] : splitLargePiece(part),
    );
}

// Fallback for oversized pieces: prefer word boundaries, but hard-split a
// single extremely long word/token if there is no safe word boundary.
function splitLargePiece(text) {
    const words = text.split(/\s+/);
    const parts = [];
    let current = "";

    for (const word of words) {
        if (word.length > MAX_CHUNK_CHARS) {
            if (current) {
                parts.push(current);
                current = "";
            }
            for (let i = 0; i < word.length; i += MAX_CHUNK_CHARS) {
                parts.push(word.slice(i, i + MAX_CHUNK_CHARS));
            }
            continue;
        }

        const nextLength = current
            ? current.length + 1 + word.length
            : word.length;
        if (nextLength > MAX_CHUNK_CHARS) {
            parts.push(current);
            current = word;
        } else {
            current = current ? `${current} ${word}` : word;
        }
    }

    if (current) parts.push(current);
    return parts;
}
