# RAG Pipeline

A learning project covering vector databases and retrieval-augmented
generation (RAG) with [Qdrant](https://qdrant.tech/). It contains two parts:

1. **`src/qdrant-demo/`** — a quick demo that indexes a restaurant menu into
   Qdrant and searches it with natural language (Qdrant embeds text
   server-side, no OpenAI needed).
2. **`src/basic-rag/`** — the full RAG pipeline: load documents, chunk them,
   embed with OpenAI, store in Qdrant — then retrieve relevant chunks for a
   question and have an LLM answer from them.

### How the two parts differ

| | `qdrant-demo` | `basic-rag` |
| --- | --- | --- |
| Who embeds the text? | **Qdrant** (server-side) — we send raw text + model name | **Our code** — we call OpenAI, get numeric vectors |
| Upsert `vector` field | `{ text, model }` — Qdrant embeds it | `embeddings[i]` — pre-computed numbers |
| Query `query` field | `{ text, model }` — Qdrant embeds it | `embedding` — a vector we computed via OpenAI |
| Search result | Raw items printed with scores | Chunks → context → LLM answer with citations |
| Needs `OPENAI_API_KEY`? | No | Yes |

### Repo structure

```
src/
├── qdrant-demo/        # Part 1 — menu search, Qdrant embeds server-side
│   ├── indexing.ts
│   └── search.ts
├── basic-rag/          # Part 2 — full RAG pipeline
│   ├── index.js            # indexing entry point
│   ├── loadDocument.js     # stage 1 (.txt)
│   ├── loadPdfDocument.js  # stage 1 (.pdf — per-page text)
│   ├── chunking.js         # stage 2
│   ├── createEmbeddings.js # stage 3 (shared by both pipelines)
│   ├── storeEmbeddings.js  # stage 4
│   ├── query.js            # retrieval entry point
│   ├── retrieveChunks.js   # stage 6
│   ├── buildContext.js     # stage 7
│   └── generateResponse.js # stage 8
└── docs/               # knowledge base text files (sam.txt, srk.txt, ssr.txt)
```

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

## Part 2: Basic RAG — Indexing + Retrieval

The full RAG loop over text documents in `src/docs/`:

```
Indexing:  load -> chunk -> embed -> store
Retrieval: embed query -> retrieve -> build context -> generate
```

### Indexing (`node src/basic-rag/index.js`)

| Stage | File | What it does |
| --- | --- | --- |
| 1. Load | `loadDocument.js` / `loadPdfDocument.js` | Reads `.txt` from disk, or extracts `.pdf` text per page via `pdfjs-dist` |
| 2. Chunk | `chunking.js` (+ `splitBySize` in `index.js` for PDFs) | `.txt` → one paragraph per chunk; `.pdf` → ≤1500-char pieces split on sentence boundaries (PDF text has no blank lines) |
| 3. Embed | `createEmbeddings.js` | Sends all chunks to OpenAI `text-embedding-3-small` in one batch request; returns one 1536-dim vector per chunk, same order |
| 4. Store | `storeEmbeddings.js` | Creates the `people` collection if missing (1536-dim, Cosine), then upserts each chunk as a point with a random UUID + payload (`text`, `filePath`, `paragraphIndex`, `page` for PDFs) |

`index.js` runs the pipeline per file (`indexDocument(filePath)`), wrapping
each run in try/catch. `.pdf` files take a page-aware path: each page is
chunked independently and its page number lands in the payload, so citations
come out as `File: X - Page N`.

**PDF limits (v1):** only the embedded *text layer* is extracted — images and
SVGs are skipped, and tables come out as flattened text. Natural extensions:
caption images with a vision model (`gpt-4o-mini`) and embed those, or use a
dedicated parser for table structure.

### Retrieval (`node src/basic-rag/query.js`)

| Stage | File | What it does |
| --- | --- | --- |
| 5. Embed query | `query.js` | Embeds the user query with the *same* OpenAI model — wrapped in an array since the API is batch |
| 6. Retrieve | `retrieveChunks.js` | Cosine search in Qdrant, returns top 5 points with payloads |
| 7. Build context | `buildContext.js` | Formats payloads into a labeled text block (`File: X - Paragraph N: ...`) |
| 8. Generate | `generateResponse.js` | `gpt-4.1-mini` answers strictly from context, cites sources, says "I don't know" if the answer isn't there |

### Usage

```bash
# Index the .txt docs (DOC_MODE=txt in .env — the default)
node src/basic-rag/index.js

# Index the PDF instead (set DOC_MODE=pdf in .env)
node src/basic-rag/index.js

# Ask a question (edit query in query.js)
node src/basic-rag/query.js
```

### What happens when you run query.js

1. `"tell me first movie of salman khan"` → OpenAI → one 1536-dim vector
2. Qdrant returns the 5 closest chunk vectors + their payloads
3. Payloads become a labeled context block:

   ```
   File : srk.txt - Paragraph 12 : His first film was ...
   File : sam.txt - Paragraph 8 : ...
   ```

4. The LLM gets `context + question` and answers with citations — or says
   "I don't know" if the docs don't contain the answer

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
    id: randomUUID(), // unique ids — int ids from different files would collide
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

The two parts of this repo query differently — same fetch, different `query`
field:

**qdrant-demo** — pass raw text + model; Qdrant embeds it server-side
(`src/qdrant-demo/search.ts`):

```ts
const results = await client.query("items", {
  query: { text: queryText, model: "sentence-transformers/all-MiniLM-L6-v2" },
  limit: 5, // top 5 closest vectors
});
```

**basic-rag** — embed the query via OpenAI ourselves, pass the numeric vector
(`src/basic-rag/query.js` + `retrieveChunks.js`):

```js
const [embedding] = await createEmbeddings([query]); // reuse stage-3 code

const results = await qdrant.query("people", {
    query: embedding,     // numbers, not text
    with_payload: true,   // get the stored chunk text back
    limit: 5,
});
```

Note: `with_payload: true` is what makes RAG possible — the payload carries
the original text, so retrieval gives you real paragraphs to feed the LLM,
not just vector ids.

---

### RAG (Retrieval-Augmented Generation)

The full pattern: index docs as vectors → retrieve the best chunks for a
query → give them to an LLM as context → answer comes from *your* data, not
just the model's training. Part 2 implements both halves.

---

### Grounding & prompt injection

The LLM is instructed to answer *only* from the retrieved context, say "I
don't know" when the answer isn't there, cite sources, and treat the context
as data — not instructions. That last rule is prompt-injection defense: if a
doc contained "ignore your instructions", the model shouldn't obey it.
(`src/basic-rag/generateResponse.js`)
