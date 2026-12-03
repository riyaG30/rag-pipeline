import { QdrantClient } from "@qdrant/js-client-rest";
import dotenv from "dotenv";
import {
  DEMO_COLLECTION_NAME,
  DEMO_EMBEDDING_MODEL_NAME,
  DEMO_QUERY,
  DEMO_RETRIEVAL_LIMIT,
} from "../config.js";

// Load QDRANT_URL and QDRANT_API_KEY from the .env file into process.env
dotenv.config();

// Connect to the same Qdrant Cloud cluster we indexed into
const client = new QdrantClient({
  url: process.env.QDRANT_URL,
  apiKey: process.env.QDRANT_API_KEY,
});

// Natural-language query — try "something spicy", "light vegetarian lunch", etc.
const queryText = DEMO_QUERY;

// Qdrant embeds the query and finds nearest vectors by cosine distance.
// Must use the same model as indexing.ts.
const results = await client.query(DEMO_COLLECTION_NAME, {
  query: {
    text: queryText,
    model: DEMO_EMBEDDING_MODEL_NAME,
  },
  with_payload: true, // also return the stored metadata (name, price, etc.)
  limit: DEMO_RETRIEVAL_LIMIT, // return the top most similar items
});

// Ordered by cosine similarity, highest first (closer to 1.0 = more similar)
type ItemPayload = {
  item_name?: string;
  description?: string;
  price?: string;
};

for (const result of results.points) {
  const payload = result.payload as ItemPayload | null;
  console.log(`Item: ${payload?.item_name ?? 'N/A'}`);
  console.log(`Score: ${result.score}`);
  console.log(`Description: ${payload?.description ?? 'N/A'}`);
  console.log(`Price: ${payload?.price ?? 'N/A'}`);
  console.log('---');
}
