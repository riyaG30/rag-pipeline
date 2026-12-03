export const VECTOR_DIMENSION = 1536;
export const EMBEDDING_MODEL_NAME = "text-embedding-3-small";
export const GENERATION_MODEL_NAME = "gpt-4.1-mini";
export const EMBEDDING_BATCH_SIZE = 100;

export const DOCUMENT_PATHS = [
    "./src/docs/ssr.txt",
    "./src/docs/srk.txt",
    "./src/docs/sam.txt",
];
export const PDF_DOCUMENT_PATH = "./src/docs/season1.pdf";

export const COLLECTION_NAME = "people";
export const VECTOR_DISTANCE = "Cosine";
export const RETRIEVAL_LIMIT = 3;
export const DEFAULT_DOC_MODE = "txt";
export const DEFAULT_QUERY = "Where did sah rukh khan did his graduation?";
export const MAX_CHUNK_CHARS = 1500;

export const DEMO_COLLECTION_NAME = "items";
export const DEMO_EMBEDDING_MODEL_NAME =
    "sentence-transformers/all-MiniLM-L6-v2";
export const DEMO_VECTOR_DIMENSION = 384;
export const DEMO_VECTOR_DISTANCE = "Cosine";
export const DEMO_RETRIEVAL_LIMIT = 5;
export const DEMO_QUERY = "protein rich dishes";
