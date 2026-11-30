# RAG Pipeline

A learning project covering vector databases and retrieval-augmented
generation (RAG) with [Qdrant](https://qdrant.tech/). It contains two parts:

1. **`src/qdrant-demo/`** — a quick demo that indexes a restaurant menu into
   Qdrant and searches it with natural language. Qdrant embeds the text
   server-side, so no OpenAI key is needed for this part.
2. **`src/basic-rag/`** — the full RAG pipeline over `.txt` and `.pdf`
   documents: load → chunk → embed with OpenAI → store in Qdrant, then at
   query time retrieve the most relevant chunks and have an LLM answer
   strictly from them, with citations.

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
├── qdrant-demo/            # Part 1 — menu search, Qdrant embeds server-side
│   ├── indexing.ts
│   └── search.ts
├── basic-rag/              # Part 2 — full RAG pipeline
│   ├── index.js            # indexing entry point (DOC_MODE: txt | pdf)
│   ├── loadDocument.js     # stage 1 (.txt)
│   ├── loadPdfDocument.js  # stage 1 (.pdf — per-page text)
│   ├── chunking.js         # stage 2 (.txt chunks)
│   ├── createEmbeddings.js # stage 3 (shared by indexing + retrieval)
│   ├── storeEmbeddings.js  # stage 4
│   ├── query.js            # retrieval entry point
│   ├── retrieveChunks.js   # stage 6
│   ├── buildContext.js     # stage 7
│   └── generateResponse.js # stage 8
└── docs/                   # knowledge base: sam.txt, srk.txt, ssr.txt,
                            # season1.pdf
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
DOC_MODE=txt                         # txt | pdf — selects indexing pipeline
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
- `src/qdrant-demo/search.ts` — sends the query text the same way, finds the
  closest vectors by cosine distance, prints the top 5.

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

The full RAG loop over documents in `src/docs/`:

```
Indexing:  load -> chunk -> embed -> store
Retrieval: embed query -> retrieve -> build context -> generate
```

### Indexing (`node src/basic-rag/index.js`)

| Stage | File | What it does |
| --- | --- | --- |
| 1. Load | `loadDocument.js` / `loadPdfDocument.js` | `.txt` → reads the file from disk; `.pdf` → extracts the text layer per page via `pdfjs-dist` |
| 2. Chunk | `chunking.js` + `splitBySize` (in `index.js`) | `.txt` → one paragraph per chunk (split on blank lines); `.pdf` → ≤1500-char pieces split on sentence boundaries |
| 3. Embed | `createEmbeddings.js` | Sends chunks to OpenAI `text-embedding-3-small` in parallel batches of 100; returns one 1536-dim vector per chunk, same order |
| 4. Store | `storeEmbeddings.js` | Creates the `people` collection if missing (1536-dim, Cosine), then upserts each chunk as a point: random UUID + vector + payload (`text`, `filePath`, `paragraphIndex`, `page` for PDFs) |

`index.js` picks the pipeline via `DOC_MODE` in `.env`:

- **`txt`** (default) — indexes the three `.txt` files, paragraph-chunked.
- **`pdf`** — indexes `season1.pdf` with the page-aware path described below.

### Retrieval (`node src/basic-rag/query.js`)

| Stage | File | What it does |
| --- | --- | --- |
| 5. Embed query | `query.js` | Embeds the user query with the *same* OpenAI model — wrapped in an array since the API is batch |
| 6. Retrieve | `retrieveChunks.js` | Cosine search in Qdrant, returns the top 5 points *with payloads* |
| 7. Build context | `buildContext.js` | Formats payloads into one labeled text block (`File: X - Paragraph N: ...` / `File: X - Page N: ...`) |
| 8. Generate | `generateResponse.js` | `gpt-4.1-mini` answers strictly from the context, cites its sources, and says "I don't know" when the docs don't contain the answer |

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

1. `"what is reinforced learning?"` → OpenAI → one 1536-dim vector
2. Qdrant returns the 5 closest chunk vectors + their payloads
3. Payloads become a labeled context block:

   ```
   File : season1.pdf - Page 12 : Reinforcement learning is ...
   File : sam.txt - Paragraph 8 : ...
   ```

4. The LLM gets `context + question` and answers with citations — or says
   "I don't know" if the docs don't contain the answer

---

## How we handle PDFs

PDFs are harder than `.txt` files: a PDF isn't plain text — it's a layout
format mixing text runs, tables, images and vector graphics. Our strategy:

**1. Extract the text layer, per page.** `loadPdfDocument.js` uses
`pdfjs-dist` (Mozilla's PDF engine) to pull each page's embedded text:

```js
const page = await doc.getPage(pageNum);
const text = (await page.getTextContent()).items.map(i => i.str).join(" ");
```

Per-page extraction matters because it gives every chunk a `page` number in
its payload — citations come out as `File: season1.pdf - Page 12`, which is
far more useful than a flat index.

**2. Split by size, not paragraphs.** Extracted PDF text has no blank lines
— `\n\n` chunking would make one giant chunk per page. `splitBySize` in
`index.js` splits each page into ≤1500-char pieces on sentence boundaries so
chunks stay focused and retrievable.

**3. Batch the embeddings.** A 145-page PDF yields ~300 chunks — too many
for one API call. `createEmbeddings` now sends batches of 100 in parallel
and concatenates results in order.

**4. Same collection, richer payload.** PDF chunks go into the same `people`
collection as `.txt` chunks — retrieval is identical, one search covers
everything. The only difference is the payload gains `page`.

**Current limits (v1):**

- Only the *text layer* is extracted — images and SVGs are invisible.
- Tables come out as flattened text (rows become words in sequence), which
  embeds poorly.
- Scanned PDFs (no text layer) would return empty pages — needs OCR.

**Natural next steps:** caption images with a vision model
(`gpt-4o-mini`: "describe this image") and embed the captions as
`type: "image"` chunks; use a layout-aware parser for real table structure;
add a `type` field to payloads so retrieval can filter by content kind.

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
re-runs safe; random UUIDs insert fresh points every run (we use UUIDs so
chunks from different files can't collide).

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
limits, and small focused chunks retrieve better than one big blob. `.txt`
files use paragraph boundaries; PDFs use a size cap since their text has no
blank lines. (`src/basic-rag/chunking.js`)

```js
text.trim().split("\n\n").map(c => c.trim()).filter(c => c.length > 0);
```

---

### Batch embedding

One OpenAI request can take an array of strings and returns a vector for
each, in the same order — much faster than one call per chunk. Large docs are
split into parallel batches of 100. (`src/basic-rag/createEmbeddings.js`)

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
