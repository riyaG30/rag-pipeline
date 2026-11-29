import { QdrantClient } from "@qdrant/js-client-rest";
import dotenv from "dotenv";

// Load QDRANT_URL and QDRANT_API_KEY from the .env file into process.env
dotenv.config();

// Connect to the same Qdrant Cloud cluster we indexed into
const client = new QdrantClient({
  url: process.env.QDRANT_URL,
  apiKey: process.env.QDRANT_API_KEY,
});

// Natural-language query — try "something spicy", "light vegetarian lunch", etc.
const queryText = "protein rich dishes";

// Qdrant embeds the query and finds nearest vectors by cosine distance.
// Must use the same model as indexing.ts.
const results = await client.query("items", {
  query: {
    text: queryText,
    model: "sentence-transformers/all-MiniLM-L6-v2",
  },
  with_payload: true, // also return the stored metadata (name, price, etc.)
  limit: 5,           // return the top 5 most similar items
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
