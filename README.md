# RAG Pipeline

A learning project covering vector databases, hybrid retrieval, and
retrieval-augmented generation (RAG) with [Qdrant](https://qdrant.tech/) and
OpenAI.

The repository has two independent parts:

1. **`src/qdrant-demo/`** — a small restaurant-menu demo. Qdrant embeds text
   server-side, so this part does not need an OpenAI key.
2. **`src/basic-rag/`** — the main RAG pipeline. It indexes local `.txt` and
   `.pdf` documents, retrieves relevant chunks using **both dense vector
   search and BM25 keyword search**, combines them with **Reciprocal Rank
   Fusion (RRF)**, and asks an LLM to answer only from the fused context.

## Repository structure

```text
src/
├── config.js               # shared paths, models, collection names, limits
├── qdrant-demo/            # Part 1 — menu search, Qdrant embeds server-side
│   ├── indexing.ts
│   └── search.ts
├── basic-rag/              # Part 2 — hybrid RAG pipeline
│   ├── index.js            # indexing entry point (DOC_MODE: txt | pdf)
│   ├── loadDocument.js     # loads .txt files
│   ├── loadPdfDocument.js  # extracts PDF text page by page
│   ├── chunking.js         # paragraph chunking for .txt files
│   ├── createEmbeddings.js # OpenAI embedding call
│   ├── storeEmbeddings.js  # deterministic Qdrant upsert
│   ├── query.js            # hybrid retrieval + generation entry point
│   ├── retrieveChunks.js   # dense vector retrieval from Qdrant
│   ├── retrieveBM25.js     # lexical BM25 retrieval over .txt files
│   ├── tokenizeText.js     # normalization and stopword removal
│   ├── rrf.js              # Reciprocal Rank Fusion
│   ├── buildContext.js     # formats chunks for the LLM prompt
│   └── generateResponse.js # grounded OpenAI answer generation
└── docs/                   # knowledge base files
```

## Setup

```bash
npm install
```

Create a `.env` file. Do not commit it:

```bash
QDRANT_URL=https://<your-cluster>.cloud.qdrant.io:6333
QDRANT_API_KEY=<your-qdrant-api-key>
OPENAI_API_KEY=<your-openai-api-key>   # needed for src/basic-rag only
DOC_MODE=txt                          # txt | pdf — selects indexing pipeline
```

## npm scripts

```bash
npm run index        # index the basic-rag documents
npm run query        # run hybrid retrieval and generate an answer
npm run demo:index   # index the qdrant-demo menu items
npm run demo:search  # search the qdrant-demo menu items
```

---

## Part 1: Qdrant demo — semantic menu search

The demo indexes restaurant menu items and searches them by meaning. It uses
Qdrant's server-side embedding support: the code sends raw text plus a model
name, and Qdrant creates the vector.

### Files

- `src/qdrant-demo/indexing.ts` — creates the configured collection and upserts
  menu items.
- `src/qdrant-demo/search.ts` — embeds the query server-side and prints similar
  menu items.

### Run it

```bash
npm run demo:index
npm run demo:search
```

The demo query and model are configured in `src/config.js`:

```js
export const DEMO_QUERY = "protein rich dishes";
export const DEMO_EMBEDDING_MODEL_NAME =
    "sentence-transformers/all-MiniLM-L6-v2";
```

### Important difference from the main RAG pipeline

| `qdrant-demo` | `basic-rag` |
| --- | --- |
| Qdrant embeds text server-side | Our code calls OpenAI for embeddings |
| `vector` is `{ text, model }` | `vector` is a numeric embedding array |
| Query is `{ text, model }` | Query is a numeric embedding array |
| Prints matching items | Retrieves chunks, fuses rankings, then generates an answer |
| Does not need OpenAI | Needs OpenAI |

---

## Part 2: Basic RAG pipeline

### High-level flow

```text
Indexing:
load document -> chunk -> embed -> upsert into Qdrant

Retrieval and generation:
embed query
    -> dense vector search in Qdrant
    -> BM25 keyword search locally
    -> run both in parallel
    -> fuse rankings with RRF
    -> build labeled context
    -> generate grounded answer
```

### Indexing: `npm run index`

`src/basic-rag/index.js` selects the indexing path using `DOC_MODE`.

| `DOC_MODE` | Input | Chunking behavior |
| --- | --- | --- |
| `txt` | files in `DOCUMENT_PATHS` | split on blank lines; one paragraph per chunk |
| `pdf` | `PDF_DOCUMENT_PATH` | extract per-page text, then split by size |

#### `.txt` indexing

Each `.txt` file is:

1. read from disk by `loadDocument.js`;
2. split into paragraphs by `chunking.js`;
3. embedded by `createEmbeddings.js`;
4. stored in Qdrant by `storeEmbeddings.js`.

#### PDF indexing

PDFs are handled page by page:

1. `loadPdfDocument.js` extracts each page's embedded text layer.
2. `splitBySize` first tries to split on sentence boundaries.
3. If a sentence, table, slide, or bullet list is still too large, the fallback
   splits by words.
4. If one unbroken token is still too large, it is hard-split by characters.
5. Every final chunk stays within `MAX_CHUNK_CHARS`.
6. `loadingTask.destroy()` is called in `finally` to release PDF.js resources.

This means PDF chunks cannot grow beyond the configured size just because a
page has no periods or normal paragraph boundaries.

### Embeddings

`createEmbeddings.js` is intentionally simple:

```js
const embeddings = await openai.embeddings.create({
    model: EMBEDDING_MODEL_NAME,
    input: chunks,
    dimensions: VECTOR_DIMENSION,
    encoding_format: "float",
});
```

OpenAI accepts an array of strings and returns one embedding per string in the
same order. The current implementation sends the full chunk array in one
request so the control flow is easy to understand.

For very large documents, manual batching and rate-limit handling may need to
be reintroduced later.

### Qdrant storage and deterministic IDs

Each Qdrant point contains:

```js
{
    id: createStableUuid(chunkId),
    vector: embeddings[index],
    payload: {
        text: chunk,
        filePath,
        paragraphIndex: index + 1,
        chunkId,
        page, // only for PDF chunks
    },
}
```

`chunkId` currently has this format:

```text
<filePath>#<1-based chunk number>
```

Example:

```text
./src/docs/sam.txt#4
```

The Qdrant point ID is deterministic because it is generated from `chunkId`.
That gives two important properties:

1. vector retrieval and BM25 can use the same `chunkId` to identify the same
   paragraph;
2. re-indexing the same unchanged documents overwrites existing points instead
   of inserting duplicate copies.

Important: deterministic IDs prevent **future** duplicates. They do not remove
duplicates already created by earlier random-ID indexing runs. For a completely
clean collection, index into a fresh collection or recreate the existing one.

---

## Hybrid retrieval and generation: `npm run query`

`src/basic-rag/query.js` performs the full retrieval pipeline.

### Step 1: Embed the query

The query is embedded with the same OpenAI model used during indexing:

```js
const [embedding] = await createEmbeddings([query]);
```

Using the same embedding model is required. Different models produce vectors in
incompatible vector spaces.

### Step 2: Run both retrievers in parallel

```js
const [vectorChunks, bm25Chunks] = await Promise.all([
    retrieveChunks(embedding),
    retrieveBM25(query),
]);
```

The two retrieval methods are independent, so `Promise.all` starts both without
waiting for one to finish before starting the other.

#### Dense vector retrieval

`retrieveChunks.js` sends the query vector to Qdrant:

```js
const results = await qdrant.query(COLLECTION_NAME, {
    query: embedding,
    with_payload: true,
    limit: RETRIEVAL_LIMIT,
});
```

Dense retrieval is semantic. It can match a query to relevant text even when
the exact words are different.

Example:

```text
query: "Where did he study?"
chunk: "He completed his graduation at Hansraj College"
```

The words are not identical, but the meaning is close.

#### BM25 lexical retrieval

`retrieveBM25.js` performs local keyword retrieval over the `.txt` corpus. It
does not use OpenAI or Qdrant.

BM25 is lexical. It is strong when the query contains exact names, rare words,
abbreviations, or important keywords.

Example:

```text
query: "Shah Rukh Khan graduation"
```

Exact tokens such as `shah`, `rukh`, `khan`, and `graduation` are directly
counted and scored.

### Step 3: Fuse rankings with RRF

`rrf.js` implements Reciprocal Rank Fusion.

Dense scores and BM25 scores are not directly comparable:

- dense retrieval returns cosine-like similarity scores;
- BM25 returns term-statistic scores with a different scale.

RRF avoids comparing those raw scores. It uses only each item's rank in each
retriever's result list.

The formula is:

```text
RRFscore(document) = Σ 1 / (c + rank_i(document))
```

Where:

| Symbol | Meaning |
| --- | --- |
| `document` | one retrieved chunk |
| `rank_i` | that chunk's rank in retriever `i` |
| `c` | smoothing constant; this project uses `60` |
| `Σ` | sum across all retrievers containing that chunk |

Example idea:

```text
vector results: [A, B, C]
BM25 results:   [B, D, A]
```

`B` appears high in both lists, so both contributions are added and `B` moves
up in the fused ranking.

The implementation uses `chunkId` as the fusion key:

```js
const key = payload.chunkId ??
    payload.filePath + "#" + payload.paragraphIndex;
```

This is why the shared `chunkId` matters. Without the same identity in both
retrievers, the same paragraph would be treated as two different results and
its RRF scores would never combine.

`rrf` defaults to `topK = 3`, and `query.js` also passes `3`, so the final
fused context currently contains at most three chunks.

### Step 4: Build labeled context

`buildContext.js` converts fused chunks into prompt context like:

```text
File : ./src/docs/sam.txt - Paragraph 4 : ...
File : ./src/docs/season1.pdf - Page 12 : ...
```

The labels let the LLM cite where each answer came from.

### Step 5: Generate a grounded answer

`generateResponse.js` instructs the model to:

- answer only from retrieved context;
- avoid external knowledge;
- say when the knowledge base does not contain the answer;
- cite supporting files, paragraphs, or pages;
- treat retrieved text as data, not instructions.

Before inserting context into the prompt, closing context-boundary text is
neutralized:

```js
const safeContext = context.replace(
    /<\/\s*context\s*>/gi,
    "&lt;/context&gt;",
);
```

This prevents a document containing `</context>` from closing the prompt's
context boundary early.

---

## BM25 implementation details

BM25 ranks chunks using normalized token matches. The implementation is in
`retrieveBM25.js` and follows this exact flow.

### 1. Load and chunk the corpus

Every file in `DOCUMENT_PATHS` is loaded and split into paragraph chunks.

Each BM25 chunk has:

```js
{
    payload: {
        text,
        filePath,
        paragraphIndex: index + 1,
        chunkId: `${filePath}#${index + 1}`,
    },
    tokens: tokenizeText(text),
}
```

`payload` is returned to the retrieval pipeline. `tokens` are only used for
BM25 scoring.

### 2. Tokenize the query

`tokenizeText` performs:

1. lowercasing;
2. accent normalization;
3. punctuation replacement;
4. whitespace splitting;
5. stopword removal.

Example:

```text
"The organic café costs $15!" -> ["organic", "cafe", "costs", "15"]
```

The query is deduplicated:

```js
const queryTerms = [...new Set(tokenizeText(query))];
```

So `"high school high"` becomes `["high", "school"]`.

### 3. Calculate `df` and `idf`

For each query term:

```text
df = number of chunks containing that term
N  = total number of chunks
```

The inverse document frequency formula used is:

```text
idf = ln(1 + (N - df + 0.5) / (df + 0.5))
```

A rare term has low `df`, so it receives higher `idf`. A common term has high
`df`, so it receives lower `idf`.

### 4. Calculate average document length

```js
avgdl = totalTokens / chunks.length;
```

This is used for length normalization.

### 5. Calculate the BM25 score

The implementation uses:

```js
const lengthNorm = 1 - b + b * (d / avgdl);
score += (idf * (tf * (k1 + 1))) / (tf + k1 * lengthNorm);
```

Variable meanings:

| Variable | Meaning |
| --- | --- |
| `tf` | term frequency: occurrences of the query term in this chunk |
| `df` | document frequency: chunks containing the query term |
| `idf` | inverse document frequency: rarity weight |
| `d` | current chunk length in tokens |
| `avgdl` | average chunk length in tokens |
| `k1` | term-frequency saturation control; currently `1.2` |
| `b` | length-normalization strength; currently `0.75` |

#### Understanding term-frequency saturation

If a term appears more often, the score increases. However, the increase slows
down as repetition grows. This prevents a chunk from ranking first only because
it repeats the same word many times.

`k1` controls this behavior:

- smaller `k1`: repetition stops helping quickly;
- larger `k1`: repetition keeps helping for longer;
- `1.2` is a common default.

#### Understanding length normalization

Suppose two chunks both contain a query term twice:

```text
chunk A length = 30 tokens
chunk B length = 300 tokens
```

Chunk B has more opportunities to contain the term by chance. BM25 increases
its length-normalization denominator, lowering its score relative to the more
focused chunk.

`b` controls the strength of this correction:

- `b = 0`: no length normalization;
- `b = 1`: full length normalization;
- `b = 0.75`: strong but not absolute normalization.

### 6. Return the top positive matches

Chunks with score zero did not match any query term, so they are removed. The
remaining chunks are sorted highest-first and the implementation returns the
top 3.

### Current BM25 limitation

BM25 currently reads only the `.txt` files from `DOCUMENT_PATHS`. PDF chunks
use a different page-aware chunking path and are not included in the local BM25
corpus yet.

BM25 also rebuilds its corpus on every query. That is simple and clear for
learning, but a production system would cache or precompute the lexical index.

---

## Dense retrieval vs lexical retrieval

| Dense/vector retrieval | BM25/lexical retrieval |
| --- | --- |
| Embeds meaning into vectors | Matches normalized tokens exactly |
| Good for paraphrases and concepts | Good for names, rare words, exact phrases |
| Needs an embedding model | Needs only token counts |
| Uses cosine similarity | Uses the BM25 ranking formula |
| Stored in Qdrant | Computed locally from text files |

Hybrid retrieval combines both because each method covers the other's weakness:

- dense search can miss exact rare keywords;
- BM25 can miss paraphrases and semantic similarity.

RRF combines their rankings without needing to compare their incompatible raw
score scales.

---

## Core concepts

### Vector embedding

A vector embedding is text converted into numbers that represent meaning.
Texts with similar meanings have vectors that are close together.

This project uses:

```text
text-embedding-3-small -> 1536 dimensions
```

for the main pipeline.

### Cosine similarity

Cosine similarity measures the angle between two vectors:

```text
cosine_similarity(A, B) = (A · B) / (||A|| × ||B||)
```

A value closer to `1` means the vectors point in a more similar direction. It
is commonly used for text embeddings because it focuses on direction/meaning
rather than vector length.

### Collection

A Qdrant collection is like a table for vectors. It is created with:

```js
{
    vectors: {
        size: VECTOR_DIMENSION,
        distance: VECTOR_DISTANCE,
    },
}
```

`size` must match the embedding model dimensions. If the collection size and
model dimensions differ, vectors cannot be compared correctly.

### Point

A point is one record in Qdrant:

```text
id + vector + payload
```

In this project, one point represents one document chunk.

### Payload

The payload is metadata stored beside the vector. Similarity search uses the
vector, but the payload is what lets us recover the original text and citation
metadata afterward.

Our payload includes:

```text
text
filePath
paragraphIndex
chunkId
page (PDF only)
```

`with_payload: true` is essential during retrieval. Without it, Qdrant would
return matching IDs/scores but not the original chunk text needed for RAG.

### Upsert

Upsert means insert-or-update:

- new ID: create a point;
- existing ID: replace/update the point.

Because this project now uses deterministic IDs, re-indexing unchanged input
overwrites the same chunks instead of adding copies.

### Chunking

Chunking splits documents into smaller pieces before embedding. Small focused
chunks retrieve better than one large document.

Current strategies:

| Input | Strategy |
| --- | --- |
| `.txt` | split on blank lines; one paragraph per chunk |
| `.pdf` | extract per page, then split by size with sentence/word/character fallbacks |

### Tokenization

Tokenization converts text into normalized word-like units before BM25 counting.
The implementation lowercases text, removes accents and punctuation, splits on
whitespace, and removes common stopwords.

Stopwords such as `the`, `is`, and `and` are removed because they occur in
almost every chunk and usually do not help distinguish relevant chunks.

### RAG

Retrieval-Augmented Generation means:

1. retrieve relevant information from your own knowledge base;
2. insert that information into the model prompt;
3. ask the model to answer using that retrieved context.

The model is therefore answering from current project data rather than relying
only on training data.

### Grounding and prompt injection defense

Grounding means constraining the answer to retrieved evidence. The generation
prompt instructs the model not to use outside knowledge and to say when the
answer is missing.

Retrieved documents are treated as data, not instructions. This matters because
a malicious or accidental document might contain text like “ignore previous
instructions.” The model is explicitly told not to follow instructions embedded
inside context.

The context-boundary sanitization additionally prevents `</context>` inside a
document from prematurely closing the prompt context block.

---

## Environment validation

Both Qdrant indexing and retrieval validate required environment variables
before creating the client:

```js
if (!process.env.QDRANT_URL || !process.env.QDRANT_API_KEY) {
    throw new Error(
        "QDRANT_URL and QDRANT_API_KEY must be set. Add them to your .env file.",
    );
}
```

This avoids silently falling back to `localhost:6333` and failing later with a
confusing `ECONNREFUSED` error.

---

## Current limitations and deliberate simplifications

These are acceptable for a learning project, but important to know:

1. **No embedding batching right now** — all chunks are sent in one OpenAI
   request for simplicity. Very large documents may require batching.
2. **BM25 is `.txt`-only** — PDF chunks are only available through dense
   retrieval.
3. **BM25 rebuilds its corpus every query** — simple, but not efficient for a
   large corpus.
4. **Old duplicates are not automatically removed** — deterministic IDs only
   prevent future duplicates.
5. **Chunk IDs are positional** — if document content or chunking logic changes,
   use a clean collection for fully consistent re-indexing.
6. **No automated tests yet** — verification currently relies on syntax checks
   and manual runs.
