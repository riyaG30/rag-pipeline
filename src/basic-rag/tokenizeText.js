const STOPWORDS = new Set([
    "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
    "of", "with", "by", "is", "are", "was", "were", "be", "been", "it",
    "this", "that", "who", "he", "she", "they", "we", "you", "i", "me",
    "him", "her", "us", "them", "any", "s",
]);

// Lowercases, normalizes punctuation/accents, and removes common stopwords.
export function tokenizeText(text, removeStopwords = true) {
    if (!text || typeof text !== "string") return [];

    const tokens = text
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean);

    return removeStopwords
        ? tokens.filter((token) => !STOPWORDS.has(token))
        : tokens;
}
