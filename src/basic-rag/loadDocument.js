import { readFile } from "node:fs/promises";

// Stage 1: Load — read the raw text file from disk
export async function loadDocuments(filePath) {
    if (!filePath || typeof filePath !== "string") {
        throw new TypeError("loadDocuments: filePath must be a non-empty string");
    }
    try {
        return await readFile(filePath, "utf-8");
    } catch (error) {
        if (error.code === "ENOENT") {
            throw new Error(`Document not found: ${filePath}`);
        }
        if (error.code === "EACCES") {
            throw new Error(`Permission denied reading: ${filePath}`);
        }
        throw new Error(`Failed to load document ${filePath}: ${error.message}`);
    }
}
