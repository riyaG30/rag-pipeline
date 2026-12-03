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
├── config.js               # shared file paths, models, collection names, limits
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
│   ├── query.js            # dense retrieval entry point
│   ├── retrieveChunks.js   # stage 6 — vector search
│   ├── retrieveBM25.js     # lexical BM25 retrieval for the .txt corpus
│   ├── tokenizeText.js     # lowercase + punctuation normalization + stopwords
│   ├── rrf.js              # placeholder for hybrid rank fusion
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

# Ask a question with dense vector retrieval
node src/basic-rag/query.js
```

`retrieveBM25` is exported as a reusable retrieval function:

```js
import { retrieveBM25 } from "./retrieveBM25.js";

const results = await retrieveBM25("high school");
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

### BM25 lexical retrieval (`retrieveBM25.js`)

`retrieveBM25.js` implements keyword-style retrieval locally. It does not use
OpenAI, embeddings, or Qdrant. Instead of asking "which chunks have a similar
meaning?", BM25 asks "which chunks contain the important words from the query,
and how often?"

#### Exact flow implemented in the file

1. **Load the text documents**

   The file paths come from `DOCUMENT_PATHS` in `src/config.js`:

   ```js
   [
     "./src/docs/ssr.txt",
     "./src/docs/srk.txt",
     "./src/docs/sam.txt",
   ]
   ```

2. **Split each document into chunks**

   Every file is read as plain text and passed through `chunkDocument()`.
   Since the `.txt` files use blank lines between paragraphs, each paragraph
   becomes one chunk.

   Every chunk is stored as:

   ```js
   {
     payload: {
       text,
       filePath,
       paragraphIndex: index + 1,
     },
     tokens: tokenizeText(text),
   }
   ```

   - `payload` is the data we want returned.
   - `tokens` is only used for BM25 counting and scoring.

3. **Tokenize the query**

   The query is lowercased, punctuation is removed, accents are normalized,
   stopwords are removed, and duplicate query terms are removed:

   ```js
   const queryTerms = [...new Set(tokenizeText(query))];
   ```

   Example:

   ```text
   "High school high!" -> ["high", "school"]
   ```

4. **Calculate `idf` for every query term**

   For each term, the implementation first counts `df`:

   ```text
   df = number of chunks that contain the term
   N  = total number of chunks
   ```

   Then it calculates:

   ```text
   idf = ln(1 + (N - df + 0.5) / (df + 0.5))
   ```

   A rare term has a small `df`, so it gets a high `idf`. A common term has a
   large `df`, so it gets a lower `idf`.

5. **Calculate average chunk length**

   ```js
   avgdl = totalTokens / chunks.length;
   ```

   BM25 needs this because long chunks naturally contain more words. Without
   correction, long chunks could rank higher only because they had more chances
   to contain a query term.

6. **Score every chunk**

   The implementation loops through every chunk and every query term:

   ```js
   const tf = tokens.filter((token) => token === term).length;
   const d = tokens.length;
   const lengthNorm = 1 - b + b * (d / avgdl);
   score += (idf * (tf * (k1 + 1))) / (tf + k1 * lengthNorm);
   ```

   Meaning of the variables exactly as used in the code:

   | Variable | Meaning |
   | --- | --- |
   | `tf` | how many times the query term appears in this chunk |
   | `d` | total number of tokens in this chunk |
   | `avgdl` | average number of tokens per chunk |
   | `lengthNorm` | length normalization factor |
   | `k1` | controls diminishing returns for repeated terms; currently `1.2` |
   | `b` | controls how strongly length affects the score; currently `0.75` |

7. **Filter, sort, and return the best matches**

   Chunks with `score === 0` did not match any query terms, so they are removed.
   The remaining chunks are sorted from highest score to lowest score, and the
   top 7 are returned.

#### Why this is useful

BM25 is especially good when the query contains exact names, rare words,
abbreviations, or important keywords. Dense vector search is better when the
query uses different words with the same meaning. That is why BM25 and vector
search are often combined later in a hybrid retrieval pipeline.

The current BM25 implementation is `.txt`-only because PDF pages use the
separate size-based chunking path in `index.js`.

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

### Tokenization

Before BM25 can count words, text is converted into comparable tokens:
lowercase → remove accents → replace punctuation with spaces → split on
whitespace → remove common stopwords. (`src/basic-rag/tokenizeText.js`)

Example:

```text
"The organic café costs $15!" -> ["organic", "cafe", "costs", "15"]
```

Stopwords such as `the`, `is`, and `and` are removed because they occur in
almost every chunk and usually add noise instead of useful ranking signal.

---

### BM25 (Best Match 25)

BM25 is a ranking algorithm for keyword search. Given a query and a list of
text chunks, it gives every chunk a score. A higher score means the chunk is a
better keyword match for the query.

BM25 improves simple word counting in three ways:

1. **Term frequency (`tf`)** — a chunk that mentions a query term should score
   higher than a chunk that does not.
2. **Inverse document frequency (`idf`)** — rare terms are more important than
   common terms.
3. **Length normalization** — long chunks should not win only because they
   contain more total words.

#### The exact formulas used in our code

For every query term, first calculate `idf`:

```text
idf = ln(1 + (N - df + 0.5) / (df + 0.5))
```

Then calculate the chunk-length correction:

```text
lengthNorm = 1 - b + b * (d / avgdl)
```

Finally, add that term's contribution to the chunk score:

```text
termScore = idf * (tf * (k1 + 1)) / (tf + k1 * lengthNorm)
score += termScore
```

The full idea is:

```text
BM25 score = sum of termScore for every unique query term
```

#### Variable meanings, matching `retrieveBM25.js`

| Code variable | Meaning | Example |
| --- | --- | --- |
| `queryTerms` | unique tokens from the query | `["high", "school"]` |
| `N` | total number of chunks | `120` |
| `df` | number of chunks containing the term | `"school"` appears in 8 chunks |
| `idf` | importance weight of the term | rare term -> higher value |
| `tf` | number of times the term appears in one chunk | `"school"` appears 3 times |
| `d` | number of tokens in the current chunk | `85` |
| `avgdl` | average tokens per chunk | `70` |
| `k1` | term-frequency saturation control | `1.2` |
| `b` | length-normalization control | `0.75` |
| `lengthNorm` | penalty/adjustment based on chunk length | larger for long chunks |

#### Understanding `tf`

`tf` means term frequency:

```text
query term: "school"
chunk: "he changed school after school for intermediate studies"
tokens containing "school" = 2
tf = 2
```

If `tf` is higher, the score increases. However, BM25 does not let repeated
words increase the score forever. This is called **term-frequency saturation**
and is controlled by `k1`.

- Smaller `k1` -> repetition stops helping quickly.
- Larger `k1` -> repetition keeps helping for longer.
- `k1 = 1.2` is a common default.

#### Understanding `df` and `idf`

`df` means document frequency. In this project, one "document" is one chunk.

```text
N = 100 chunks
"school" appears in 10 chunks -> df = 10
"sushant" appears in 2 chunks -> df = 2
```

Because `"sushant"` is rarer, it is more useful for identifying the right
chunk, so BM25 gives it a higher `idf`.

#### Understanding length normalization

Suppose two chunks both contain `"school"` twice:

```text
chunk A length = 30 tokens
chunk B length = 300 tokens
average length = 100 tokens
```

Chunk B is much longer than average. It may contain the query term only by
chance, so BM25 lowers its score relative to the shorter, more focused chunk.

This line does that correction:

```js
const lengthNorm = 1 - b + b * (d / avgdl);
```

- If `d` is close to `avgdl`, the correction is close to normal.
- If `d` is much larger than `avgdl`, `lengthNorm` becomes larger.
- A larger `lengthNorm` increases the denominator, so the final score becomes smaller.
- `b = 0.75` means length normalization is strong but not absolute.

#### Why zero-score chunks are removed

If none of the query terms appear in a chunk, then every `tf` is zero and the
chunk's score is zero. Since it is not a keyword match, the implementation
filters it out before sorting:

```js
.filter(({ score }) => score > 0)
.sort((a, b) => b.score - a.score)
.slice(0, 7)
```

So the final result is the top 7 positive-scoring chunks, highest score first.

---

### Dense vs lexical retrieval

| Dense/vector retrieval | BM25/lexical retrieval |
| --- | --- |
| Embeds meaning into vectors | Matches normalized tokens exactly |
| Good for paraphrases and concepts | Good for names, rare words, exact phrases |
| Needs an embedding model | Needs only token counts |
| Uses cosine similarity | Uses the BM25 ranking formula |

Hybrid search combines both ranked lists, often with Reciprocal Rank Fusion
(RRF), to get the benefits of semantic matching and exact keyword matching.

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
