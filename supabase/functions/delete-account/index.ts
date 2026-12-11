import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Use POST to request account deletion." }, 405);

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Sign in before requesting account deletion." }, 401);
  }

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonymousKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !anonymousKey || !serviceRoleKey) {
    console.error("Account deletion function is missing Supabase environment settings.");
    return jsonResponse({ error: "Account deletion is not configured. Contact support." }, 500);
  }

  let requestBody: unknown;
  try {
    requestBody = await request.json();
  } catch {
    return jsonResponse({ error: "The account deletion request was not valid JSON." }, 400);
  }
  if (typeof requestBody !== "object" || requestBody === null || Array.isArray(requestBody)) {
    return jsonResponse({ error: "The account deletion request was not valid." }, 400);
  }

  const successorUsername = Reflect.get(requestBody, "successorUsername");
  if (Reflect.get(requestBody, "confirmation") !== "DELETE") {
    return jsonResponse({ error: "Explicitly confirm account deletion by typing DELETE." }, 400);
  }
  if (successorUsername !== null && successorUsername !== undefined
    && (typeof successorUsername !== "string" || successorUsername.length > 24)) {
    return jsonResponse({ error: "Enter a valid successor username." }, 400);
  }

  const accessToken = authorization.slice("Bearer ".length);
  const userClient = createClient(projectUrl, anonymousKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const adminClient = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser(accessToken);
  if (userError || !userData.user || userData.user.is_anonymous) {
    return jsonResponse({ error: "Sign in with a permanent account before deleting it." }, 401);
  }

  const normalizedSuccessor = typeof successorUsername === "string" ? successorUsername.trim() : null;
  if (normalizedSuccessor && !/^[a-z0-9@*_.-]{3,24}$/i.test(normalizedSuccessor)) {
    return jsonResponse({ error: "Enter a valid 3–24 character username for quiz succession." }, 400);
  }

  try {
    const { data: profile, error: profileError } = await adminClient
      .from("profiles")
      .select("avatar_url")
      .eq("id", userData.user.id)
      .maybeSingle();
    if (profileError) throw profileError;
    if (!profile) return jsonResponse({ error: "Your profile could not be found." }, 404);
    if (profile.avatar_url && profile.avatar_url !== `${userData.user.id}/avatar`) {
      return jsonResponse({ error: "The profile picture path could not be verified safely. Contact support before deleting this account." }, 400);
    }

    const { error: preparationError } = await userClient.rpc("prepare_my_account_deletion", {
      _successor_username: normalizedSuccessor,
    });
    if (preparationError) return jsonResponse({ error: preparationError.message }, 400);

    if (profile.avatar_url) {
      const { error: avatarError } = await adminClient.storage
        .from("profile-avatars")
        .remove([profile.avatar_url]);
      if (avatarError) {
        console.error("Could not remove the account avatar before deletion.", avatarError);
        return jsonResponse({ error: "The profile picture could not be securely removed. Your account was not deleted; please retry." }, 500);
      }
    }

    const { error: deletionError } = await adminClient.auth.admin.deleteUser(userData.user.id);
    if (deletionError) {
      console.error("Supabase rejected account deletion.", deletionError);
      return jsonResponse({ error: "The account could not be deleted. Your sign-in remains active; please retry or contact support." }, 500);
    }

    return jsonResponse({ deleted: true });
  } catch (error) {
    console.error("Account deletion failed before completion.", error);
    return jsonResponse({ error: "The account could not be deleted. Your sign-in remains active; please retry or contact support." }, 500);
  }
});
