// Upload rows go in pieces that fit the server's request size, and the answers are put back together.
const MAX_BYTES = 6_000_000;
const MAX_ROWS = 2000;

export function chunkRows(rows) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const row of rows) {
    const bytes = new TextEncoder().encode(JSON.stringify(row)).length + 1;
    if (current.length && (size + bytes > MAX_BYTES || current.length >= MAX_ROWS)) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(row);
    size += bytes;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export async function sendRows(call, body) {
  const out = { rows: [], counts: {}, added: 0, duplicates: 0, errors: 0, batches: [] };
  let offset = 0;
  for (const rows of chunkRows(body.rows)) {
    const result = await call({ ...body, rows });
    out.rows.push(...(result.rows ?? []).map((r) => ({ ...r, index: r.index + offset })));
    for (const [k, v] of Object.entries(result.counts ?? {})) out.counts[k] = (out.counts[k] ?? 0) + v;
    out.added += result.added ?? 0;
    out.duplicates += result.duplicates ?? 0;
    out.errors += result.errors ?? 0;
    if (result.batch) out.batches.push(result.batch);
    offset += rows.length;
  }
  return out;
}
