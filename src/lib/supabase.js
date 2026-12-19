import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error(
    "Missing Supabase configuration. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.",
  );
}

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const ENTITY_TABLES = {
  BacktestRun: "backtest_runs",
  BridgeCommand: "bridge_commands",
  BrokerConnection: "broker_connections",
  EngineConfig: "engine_configs",
  Signal: "signals",
  Trade: "trades",
  User: "profiles",
};

const normalizeTable = (entity) => ENTITY_TABLES[entity] ?? `${entity}s`.toLowerCase();

function applyFilters(query, filters = {}) {
  let result = query;
  for (const [key, value] of Object.entries(filters)) {
    if (value == null) continue;
    if (typeof value === "object" && !Array.isArray(value)) {
      if ("in" in value) result = result.in(key, value.in);
      if ("gte" in value) result = result.gte(key, value.gte);
      if ("lte" in value) result = result.lte(key, value.lte);
    } else {
      result = result.eq(key, value);
    }
  }
  return result;
}

function applySort(query, sort) {
  if (!sort) return query;
  const descending = sort.startsWith("-");
  const column = sort.replace(/^[-+]/, "").replace(/^created_date$/, "created_at");
  return query.order(column, { ascending: !descending });
}

export function createEntityAdapter(client, defaultUserIdProvider) {
  const entity = (name) => {
    const table = normalizeTable(name);
    return {
      async list(options = {}) {
        const limit = options.limit ?? 100;
        const offset = Number(options.cursor ?? 0) || 0;
        let query = client.from(table).select("*", { count: "exact" }).range(offset, offset + limit - 1);
        query = applySort(query, options.sort);
        const { data, error, count } = await query;
        if (error) throw error;
        const hasMore = (count ?? 0) > offset + limit;
        return { items: data ?? [], has_more: hasMore, next_cursor: hasMore ? String(offset + limit) : null };
      },
      async filter(filters = {}, options = {}) {
        const limit = options.limit ?? 100;
        const offset = Number(options.cursor ?? 0) || 0;
        let query = applyFilters(client.from(table).select("*", { count: "exact" }), filters);
        query = applySort(query, options.sort).range(offset, offset + limit - 1);
        const { data, error, count } = await query;
        if (error) throw error;
        const hasMore = (count ?? 0) > offset + limit;
        return { items: data ?? [], has_more: hasMore, next_cursor: hasMore ? String(offset + limit) : null };
      },
      async get(id) {
        const { data, error } = await client.from(table).select("*").eq("id", id).single();
        if (error) throw error;
        return data;
      },
      async create(values) {
        let userId = values.created_by_id ?? null;
        if (!userId && typeof defaultUserIdProvider === "function") {
          userId = await defaultUserIdProvider();
        }
        if (!userId) {
          const { data: userData } = await client.auth.getUser();
          userId = userData?.user?.id ?? null;
        }
        const payload =
          table === "profiles"
            ? values
            : userId
              ? { ...values, created_by_id: userId }
              : { ...values };
        const { data, error } = await client.from(table).insert(payload).select().single();
        if (error) throw error;
        return data;
      },
      async update(id, values) {
        const { data, error } = await client.from(table).update(values).eq("id", id).select().single();
        if (error) throw error;
        return data;
      },
      async delete(id) {
        const { error } = await client.from(table).delete().eq("id", id);
        if (error) throw error;
        return true;
      },
      async updateMany(filters, values) {
        const updatePayload = values?.$set ?? values;
        const directFilters = { ...filters };
        const orFilters = directFilters.$or;
        delete directFilters.$or;
        let updateQuery = applyFilters(client.from(table).update(updatePayload), directFilters);
        if (Array.isArray(orFilters)) {
          const clauses = orFilters.flatMap((condition) =>
            Object.entries(condition).flatMap(([key, conditionValue]) => {
              if (conditionValue && typeof conditionValue === "object") {
                if ("$lt" in conditionValue) return [`${key}.lt.${conditionValue.$lt}`];
                if ("$exists" in conditionValue && conditionValue.$exists === false) return [`${key}.is.null`];
              }
              return [`${key}.eq.${conditionValue}`];
            }),
          );
          if (clauses.length) updateQuery = updateQuery.or(clauses.join(","));
        }
        let query = updateQuery;
        const { data, error } = await query.select();
        if (error) throw error;
        return { updated: (data ?? []).length, items: data ?? [] };
      },
      async bulkUpdate(updates) {
        return Promise.all(updates.map(({ id, data }) => this.update(id, data)));
      },
    };
  };
  return new Proxy({}, { get: (_, name) => entity(name) });
}
