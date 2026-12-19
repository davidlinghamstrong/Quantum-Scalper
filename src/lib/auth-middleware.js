import { createClient } from "@supabase/supabase-js";
import { createMiddleware } from "@tanstack/react-start";
import { getRequest, setResponseStatus } from "@tanstack/react-start/server";
import { supabase } from "@/lib/supabase";
import { createEntityAdapter } from "@/lib/supabase";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

function createServerSupabase(accessToken) {
  return createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: accessToken ? { headers: { Authorization: `Bearer ${accessToken}` } } : {},
  });
}

const supabaseClientAdapter = (client, defaultUserIdProvider) => ({
  auth: {
    async me() {
      const { data, error } = await client.auth.getUser();
      if (error) return null;
      const user = data?.user;
      if (!user) return null;
      const { data: profile } = await client.from("profiles").select("*").eq("id", user.id).maybeSingle();
      return { ...user, id: user.id, role: profile?.role ?? "user" };
    },
  },
  entities: createEntityAdapter(client, defaultUserIdProvider),
  asServiceRole: undefined,
});

const withSupabase = async (next, request) => {
  let client;
  const authorization = request.headers.get("authorization");
  const accessToken = authorization?.startsWith("Bearer ") ? authorization.slice(7) : null;
  const serverClient = createServerSupabase(accessToken);
  let userId = null;
  if (accessToken) {
    const { data } = await serverClient.auth.getUser(accessToken);
    userId = data?.user?.id ?? null;
  }
  const defaultUserIdProvider = async () => userId;
  return next({
    context: {
      getBase44: () => {
        if (client) return client;
        const adapter = supabaseClientAdapter(serverClient, defaultUserIdProvider);
        const serviceRoleKey =
          typeof process !== "undefined" ? process.env?.SUPABASE_SERVICE_ROLE_KEY : undefined;
        if (serviceRoleKey) {
          const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
            auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          });
          adapter.asServiceRole = supabaseClientAdapter(serviceClient, defaultUserIdProvider);
        } else {
          adapter.asServiceRole = adapter;
        }
        return (client = adapter);
      },
    },
  });
};

export const authMiddleware = createMiddleware({ type: "function" })
  .client(async ({ next }) => {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  })
  .server(({ next, request = getRequest() }) => withSupabase(next, request));

export const base44RequestMiddleware = createMiddleware({ type: "request" }).server(({ next, request }) =>
  withSupabase(next, request),
);

export const requireUser = createMiddleware({ type: "function" }).server(async ({ next, context }) => {
  const user = await context.getBase44().auth.me();
  if (!user) {
    setResponseStatus(401);
    throw Object.assign(new Error("Unauthorized"), { status: 401, code: "UNAUTHORIZED" });
  }
  return next({ context: { user } });
});

export const verifyCaller = (verify) =>
  createMiddleware({ type: "request" }).server(async ({ next, request, context }) => {
    const caller = await verify({ request, context });
    if (!caller) {
      setResponseStatus(401);
      throw Object.assign(new Error("Unauthorized"), { status: 401, code: "UNAUTHORIZED" });
    }
    return next({ context: { caller } });
  });
