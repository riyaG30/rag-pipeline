export function chunkDocument(text) {
    // paragraph based chunking
    // the whole file will become array of chunks , where each chunk is a paragraph
    return text.trim().
    split("\n\n")
    .map(chunk => chunk.trim())
    .filter(chunk => chunk.length > 0);
   
}