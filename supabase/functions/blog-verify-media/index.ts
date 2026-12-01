import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createMediaVerifier } from "./handler.mjs";

const url = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !anonKey || !serviceKey) throw new Error("Blog verifier configuration is missing");

const privilegedClient = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const userClient = (authorization: string) => createClient(url, anonKey, {
  global: { headers: { Authorization: authorization } },
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(createMediaVerifier({ userClient, privilegedClient }));
