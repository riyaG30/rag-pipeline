
import {loadDocuments} from "./loadDocument.js"
import {chunkDocument} from "./chunking.js"
import {createEmbeddings} from "./createEmbeddings.js"






const filePath = "./src/docs/sam.txt"
const data = await loadDocuments(filePath)
console.log(data);
const chunks = chunkDocument(data) // this is an arrat of chunks 
console.log(chunks);
const embeddings = createEmbeddings(chunks)
console.log(embeddings);


