import { chunkDocument } from "./chunking.js";
import { createEmbeddings } from "./createEmbeddings.js";
import { loadDocuments } from "./loadDocument.js";
import { storeEmbeddings } from "./storeEmbeddings.js";
const filePath = "./src/docs/sam.txt";
const data = await loadDocuments(filePath);
console.log(data);
const chunks = chunkDocument(data); // this is an arrat of chunks
console.log(chunks);
const embeddings = await createEmbeddings(chunks);
console.log(embeddings);
await storeEmbeddings(filePath, chunks, embeddings);
