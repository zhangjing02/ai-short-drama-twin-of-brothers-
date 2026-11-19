import fs from "node:fs";
import path from "node:path";

/**
 * Read persisted generation session items from disk.
 */
export function readSessions(sessionsPath) {
  if (!fs.existsSync(sessionsPath)) {
    return { version: 1, items: [] };
  }
  const parsed = JSON.parse(fs.readFileSync(sessionsPath, "utf8"));
  return {
    version: 1,
    items: Array.isArray(parsed.items) ? parsed.items : [],
  };
}

/**
 * Persist a new image or video generation step to sessions.json.
 */
export function appendSessionItem(sessionsPath, item) {
  fs.mkdirSync(path.dirname(sessionsPath), { recursive: true });
  const store = readSessions(sessionsPath);
  const record = {
    createdAt: new Date().toISOString(),
    ...item,
  };
  store.items.push(record);
  fs.writeFileSync(sessionsPath, JSON.stringify(store, null, 2) + "\n", "utf8");
  return record;
}

/**
 * Find a session record by exact interactionId or unique prefix.
 */
export function findSessionById(sessionsPath, queryId) {
  const { items } = readSessions(sessionsPath);
  const exact = items.find((item) => item.interactionId === queryId);
  if (exact) return exact;

  const matches = items.filter(
    (item) => typeof item.interactionId === "string" && item.interactionId.startsWith(queryId)
  );
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) {
    throw new Error(
      `Ambiguous interactionId prefix "${queryId}" matches ${matches.length} entries; provide more characters.`
    );
  }
  return null;
}

/**
 * Trace the ancestor chain of a given interactionId from root draft to current revision.
 */
export function getSessionLineage(sessionsPath, targetId) {
  const { items } = readSessions(sessionsPath);
  const byId = new Map(items.map((item) => [item.interactionId, item]));
  let current = findSessionById(sessionsPath, targetId);
  const chain = [];
  const visited = new Set();

  while (current && !visited.has(current.interactionId)) {
    visited.add(current.interactionId);
    chain.unshift(current);
    current = current.previousInteractionId
      ? byId.get(current.previousInteractionId) || null
      : null;
  }
  return chain;
}
