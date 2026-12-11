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
  if (request.method !== "POST") return jsonResponse({ error: "Use POST for account moderation." }, 405);

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Sign in with a platform administrator account." }, 401);
  }

  const projectUrl = Deno.env.get("SUPABASE_URL");
  const anonymousKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!projectUrl || !anonymousKey || !serviceRoleKey) {
    console.error("Account moderation function is missing Supabase environment settings.");
    return jsonResponse({ error: "Account moderation is not configured. Contact support." }, 500);
  }

  let requestBody: unknown;
  try {
    requestBody = await request.json();
  } catch {
    return jsonResponse({ error: "The account moderation request was not valid JSON." }, 400);
  }
  if (typeof requestBody !== "object" || requestBody === null || Array.isArray(requestBody)) {
    return jsonResponse({ error: "The account moderation request was not valid." }, 400);
  }

  const targetUserId = Reflect.get(requestBody, "userId");
  const action = Reflect.get(requestBody, "action");
  const reason = Reflect.get(requestBody, "reason");
  if (typeof targetUserId !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId)) {
    return jsonResponse({ error: "Choose a valid account." }, 400);
  }
  if (action !== "suspend" && action !== "reinstate") {
    return jsonResponse({ error: "Choose suspend or reinstate." }, 400);
  }
  if (typeof reason !== "string" || reason.trim().length < 5 || reason.trim().length > 1000) {
    return jsonResponse({ error: "Provide a reason of 5 to 1000 characters." }, 400);
  }

  const accessToken = authorization.slice("Bearer ".length);
  const userClient = createClient(projectUrl, anonymousKey, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const serviceClient = createClient(projectUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: authData, error: authError } = await userClient.auth.getUser(accessToken);
  if (authError || !authData.user || authData.user.is_anonymous) {
    return jsonResponse({ error: "Sign in with a registered platform administrator account." }, 401);
  }

  const { data: isAdmin, error: adminCheckError } = await userClient.rpc("is_platform_admin");
  if (adminCheckError) {
    console.error("Could not verify platform administrator access.", adminCheckError);
    return jsonResponse({ error: "Platform administrator access could not be verified." }, 500);
  }
  if (isAdmin !== true) return jsonResponse({ error: "Platform administrator access is required." }, 403);
  if (targetUserId === authData.user.id) {
    return jsonResponse({ error: "You cannot suspend or reinstate your own account." }, 400);
  }

  const { data: targetIsAdmin, error: targetAdminCheckError } = await userClient.rpc(
    "platform_admin_is_target_admin",
    { _user_id: targetUserId },
  );
  if (targetAdminCheckError) {
    console.error("Could not verify target platform administrator status.", targetAdminCheckError);
    return jsonResponse({ error: "The target account could not be verified safely." }, 500);
  }
  if (targetIsAdmin) {
    return jsonResponse({ error: "Platform administrators cannot suspend or reinstate another platform administrator." }, 400);
  }

  const { data: targetData, error: targetError } = await serviceClient.auth.admin.getUserById(targetUserId);
  if (targetError || !targetData.user || targetData.user.is_anonymous) {
    return jsonResponse({ error: "The registered account could not be found." }, 404);
  }

  const { data: auditRecord, error: auditInsertError } = await serviceClient
    .from("account_moderation_actions")
    .insert({
      moderator_id: authData.user.id,
      target_user_id: targetUserId,
      action,
      reason: reason.trim(),
    })
    .select("id")
    .single();
  if (auditInsertError) {
    console.error("Could not create the account moderation audit record.", auditInsertError);
    return jsonResponse({ error: "The moderation action could not be recorded; no account change was made." }, 500);
  }

  const { error: updateError } = await serviceClient.auth.admin.updateUserById(targetUserId, {
    ban_duration: action === "suspend" ? "876000h" : "none",
  });

  if (updateError) {
    const { error: auditUpdateError } = await serviceClient
      .from("account_moderation_actions")
      .update({
        outcome: "failed",
        failure_summary: updateError.message.slice(0, 500),
        completed_at: new Date().toISOString(),
      })
      .eq("id", auditRecord.id);
    if (auditUpdateError) console.error("Could not finalize the failed moderation audit record.", auditUpdateError);
    console.error("Supabase rejected the account moderation action.", updateError);
    return jsonResponse({ error: "The account change failed; the attempt was recorded for review." }, 502);
  }

  const { error: auditCompleteError } = await serviceClient
    .from("account_moderation_actions")
    .update({ outcome: "succeeded", completed_at: new Date().toISOString() })
    .eq("id", auditRecord.id);
  if (auditCompleteError) {
    console.error("Account state changed, but the moderation audit record could not be finalized.", auditCompleteError);
    return jsonResponse({ error: "The account change succeeded, but its audit record needs administrator review." }, 500);
  }

  return jsonResponse({ updated: true });
});
