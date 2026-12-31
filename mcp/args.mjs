// What every MCP tool shares: its error for a caller's mistake, required arguments, result limits
// and pages of results (docs/mcp.md).

// A mistake the caller can fix (a missing argument, an unknown id, a refused corpus search). The
// server answers it as a tool result with isError, so the model reads the message and tries again.
export class ToolError extends Error {}

// Results per call: DEFAULT_LIMIT unless the caller asks for fewer or more, never above MAX_LIMIT
// (find_by_feature reads one record file per result, and a Worker may make 50 fetches per call).
export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 25;

export const limitSchema = { type: 'integer', minimum: 1, maximum: MAX_LIMIT };
export const cursorSchema = {
  type: 'string',
  description: 'nextCursor from the previous result, for the next page',
};

export function need(args, name) {
  const value = args[name];
  if (typeof value !== 'string' || !value.trim()) throw new ToolError(`"${name}" is required`);
  return value.trim();
}

export const limitOf = (value) =>
  Math.min(MAX_LIMIT, Math.max(1, Number.isInteger(value) ? value : DEFAULT_LIMIT));

// One page of rows. The cursor is opaque to the caller: the offset of the page, base64url-encoded.
export function page(rows, args) {
  let start = 0;
  if (args.cursor !== undefined) {
    let decoded = '';
    try {
      decoded = atob(String(args.cursor).replace(/-/g, '+').replace(/_/g, '/'));
    } catch {
      // Not base64: refused below.
    }
    start = /^\d+$/.test(decoded) ? Number(decoded) : -1;
    if (start < 0 || start > rows.length)
      throw new ToolError('"cursor" is not one this server gave');
  }
  const end = start + limitOf(args.limit);
  const next = end < rows.length ? btoa(String(end)).replace(/\+/g, '-').replace(/\//g, '_') : null;
  return { rows: rows.slice(start, end), nextCursor: next };
}
