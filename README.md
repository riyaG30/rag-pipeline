# RAG Pipeline

A learning project covering vector databases and retrieval-augmented
generation (RAG) with [Qdrant](https://qdrant.tech/). It contains two parts:

1. **`src/qdrant-demo/`** — a quick demo that indexes a restaurant menu into
   Qdrant and searches it with natural language (Qdrant embeds text
   server-side, no OpenAI needed).
2. **`src/basic-rag/`** — the actual RAG indexing pipeline: load a document,
   chunk it, embed each chunk with OpenAI, and store the vectors in Qdrant.

## Setup

```bash
npm install
```

Create a `.env` file (never commit it):

```
QDRANT_URL=https://<your-cluster>.cloud.qdrant.io:6333
QDRANT_API_KEY=<your-qdrant-api-key>
OPENAI_API_KEY=<your-openai-api-key>   # needed for src/basic-rag only
```

---

## Part 1: Qdrant Demo — Semantic Menu Search

Indexes a restaurant menu into Qdrant and searches it by *meaning*, not
keywords (e.g. `"protein rich dishes"`, `"something spicy"`). Embeddings are
generated **server-side by Qdrant** using `all-MiniLM-L6-v2` — we just send
raw text.

### Files

- `src/qdrant-demo/indexing.ts` — creates the `items` collection
  (384-dim, Cosine), converts each menu item into a point
  (`id` + text-to-embed + payload), and upserts it. Run once — it throws 409
  if the collection exists.
- `src/qdrant-demo/search.ts` — embeds the query text with the same model,
  finds the closest vectors by cosine distance, prints the top 5.

### Usage

```bash
# One-time: create the collection and index all menu items
node src/qdrant-demo/indexing.ts

# Search (edit queryText in search.ts to try different queries)
node src/qdrant-demo/search.ts
```

Example output:

```
Item: Chicken Tikka Masala
Score: 0.50885826
Description: Tandoori chicken in creamy tomato sauce with aromatic spices...
Price: $15.95
---
```

### Issues faced & fixes

- **`ECONNREFUSED 127.0.0.1:6333`** — `.env` wasn't loaded, so the client
  defaulted to localhost. Fixed with `dotenv.config()`.
- **Version incompatibility** — client `1.18.0` vs server `1.20.2`. Fixed by
  upgrading `@qdrant/js-client-rest`.
- **`409 Conflict`** — `createCollection` fails if the collection already
  exists.
- **Model mismatch** — the embedding model must be identical for indexing and
  search, and its output size must match the collection's `size`.

---

## Part 2: Basic RAG — Indexing Pipeline

A 4-stage pipeline that indexes a text document into Qdrant for later
retrieval:

```
load -> chunk -> embed -> store
```

| Stage | File | What it does |
|---|---|---|
| 1. Load | `loadDocument.js` | Reads the raw text file from disk |
| 2. Chunk | `chunking.js` | Splits text on blank lines — one paragraph per chunk |
| 3. Embed | `createEmbeddings.js` | Sends all chunks to OpenAI `text-embedding-3-small` in one batch request; returns one 1536-dim vector per chunk, same order |
| 4. Store | `storeEmbeddings.js` | Creates the `people` collection if missing (1536-dim, Cosine), then upserts each chunk as a point with a random UUID + payload (`text`, `filePath`, `paragraphIndex`) |

`index.js` wires the stages together, wrapping the whole run in try/catch.
Each stage also validates its inputs and throws clear errors (missing env
vars, file not found, empty chunks, mismatched counts).

### Usage

```bash
# Ingests ./src/docs/sam.txt (change filePath in index.js for other docs)
node src/basic-rag/index.js
```

### Still to build (retrieval phase)

1. Embed the user query with the same OpenAI model
2. Search Qdrant for the closest chunk vectors
3. Pass retrieved chunks + query to an LLM
4. Return the LLM's answer

---

## Key concepts learned

### Vector embedding

Text turned into a list of numbers that captures its *meaning*. Similar texts
→ similar vectors → that's what makes semantic search work. Each model has a
fixed output size: 384 dims for `all-MiniLM-L6-v2`, 1536 for
`text-embedding-3-small`.

---

### Collection

A named store of vectors in Qdrant — think "table". You declare the vector
`size` (must match your model's output) and the `distance` metric up front.
(`src/qdrant-demo/indexing.ts`)

```ts
await client.createCollection("items", {
  vectors: { size: 384, distance: "Cosine" },
});
```

---

### Point

One record in a collection: `id` + `vector` + optional `payload`. It's the
unit you upsert and search.

---

### Payload

Metadata (JSON) stored next to a vector — name, price, original chunk text.
Similarity only looks at the vector; the payload just rides along and comes
back with results. That's how you recover the actual *text* after a vector
match — essential for RAG.

---

### Cosine similarity

Measures the angle between two vectors, ignoring length. Closer to 1.0 = more
similar in meaning. The standard metric for text embeddings.

---

### Upsert

Insert-or-update: existing id → overwrite, new id → create. Fixed ids make
re-runs safe; random UUIDs insert fresh points every run.

The two parts of this repo build the point's `vector` differently:

**basic-rag** — we embed via OpenAI ourselves and pass the numeric vector
(`src/basic-rag/storeEmbeddings.js`):

```js
const points = chunks.map((chunk, index) => ({
    id: index, // sequential ids -> re-runs overwrite, no duplicates
    vector: embeddings[index], // numbers we got back from OpenAI
    payload: { text: chunk, paragraphIndex: index },
}));
await qdrant.upsert("people", { points });
```

**qdrant-demo** — we pass raw text + model name and Qdrant embeds it
server-side (`src/qdrant-demo/indexing.ts`):

```ts
points.push({
  id: idx,
  vector: {
    text: `${menuItem[0]} ${menuItem[1]}`,           // raw text, not numbers
    model: "sentence-transformers/all-MiniLM-L6-v2", // Qdrant embeds it for us
  },
  payload: { item_name: menuItem[0], price: menuItem[2] },
});
await client.upsert("items", { points });
```

---

### Chunking

Splitting a document into smaller pieces before embedding — models have input
limits, and small focused chunks retrieve better than one big blob. Ours is
paragraph-based. (`src/basic-rag/chunking.js`)

```js
text.trim().split("\n\n").map(c => c.trim()).filter(c => c.length > 0);
```

---

### Batch embedding

One OpenAI request can take an array of strings and returns a vector for
each, in the same order — much faster than one call per chunk.
(`src/basic-rag/createEmbeddings.js`)

```js
const embeddings = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: arrayOfChunks, // array of strings -> one vector per string
});
```

---

### Semantic search

Embed the query with the *same model* used at indexing, then take the closest
stored vectors. Mixing models = incompatible vector spaces = garbage results.
(`src/qdrant-demo/search.ts`)

```ts
const results = await client.query("items", {
  query: { text: queryText, model: "sentence-transformers/all-MiniLM-L6-v2" },
  limit: 5, // top 5 closest vectors
});
```

---

### RAG (Retrieval-Augmented Generation)

The full pattern: index docs as vectors → retrieve the best chunks for a
query → give them to an LLM as context → answer comes from *your* data, not
just the model's training. Part 2 implements the indexing half.
