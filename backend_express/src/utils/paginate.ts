/**
 * Fetches every row from a Supabase PostgREST query by paging in 1,000-row chunks.
 * Avoids PostgREST's default `PGRST_DB_MAX_ROWS = 1000` silent truncation on live tables.
 *
 * Pass a factory returning a fresh query builder with deterministic `.order(...)`.
 */
export const SUPABASE_PAGE_SIZE = 1000;

export async function fetchAllRows<T = Record<string, unknown>>(
  buildPageQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  maxRows = 50_000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < maxRows; from += SUPABASE_PAGE_SIZE) {
    const to = from + SUPABASE_PAGE_SIZE - 1;
    const { data, error } = await buildPageQuery(from, to);
    if (error) throw error;
    const batch = data ?? [];
    out.push(...batch);
    if (batch.length < SUPABASE_PAGE_SIZE) break;
  }
  return out;
}
