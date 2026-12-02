import webpush from "npm:web-push";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders });
  }

  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT");
  if (!publicKey || !privateKey || !subject) {
    return new Response("VAPID configuration missing", { status: 500, headers: corsHeaders });
  }

  webpush.setVapidDetails(subject, publicKey, privateKey);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response("Supabase configuration missing", { status: 500, headers: corsHeaders });
  }

  const authorization = request.headers.get("Authorization");
  const bearer = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!bearer) {
    return new Response("Authorization required", { status: 401, headers: corsHeaders });
  }
  const userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: Deno.env.get("SUPABASE_ANON_KEY") || serviceRoleKey,
      Authorization: `Bearer ${bearer}`,
    },
  });
  if (!userResponse.ok) {
    return new Response("Invalid session", { status: 401, headers: corsHeaders });
  }
  const user = await userResponse.json();
  const adminResponse = await fetch(
    `${supabaseUrl}/rest/v1/admins?select=user_id&user_id=eq.${encodeURIComponent(user.id)}`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  );
  if (!adminResponse.ok) {
    return new Response("Authorization check failed", { status: 502, headers: corsHeaders });
  }
  const admins = await adminResponse.json();
  if (!admins.length) {
    return new Response("Administrator access required", { status: 403, headers: corsHeaders });
  }
  const tokenParts = bearer.split(".");
  if (tokenParts.length !== 3) {
    return new Response("Invalid session", { status: 401, headers: corsHeaders });
  }
  let claims: { aal?: string };
  try {
    claims = JSON.parse(
      atob(tokenParts[1].replace(/-/g, "+").replace(/_/g, "/").padEnd(
        Math.ceil(tokenParts[1].length / 4) * 4,
        "=",
      )),
    );
  } catch {
    return new Response("Invalid session", { status: 401, headers: corsHeaders });
  }
  if (claims.aal !== "aal2") {
    return new Response("AAL2 administrator session required", { status: 403, headers: corsHeaders });
  }

  let payload: { title?: string; body?: string; link?: string; kind?: string };
  try {
    payload = await request.json();
  } catch {
    return new Response("Invalid JSON", { status: 400, headers: corsHeaders });
  }

  const title = String(payload.title || "MSGI One").slice(0, 100);
  const body = String(payload.body || "").slice(0, 250);
  const link = String(payload.link || "/").slice(0, 500);
  const kind = String(payload.kind || "general").slice(0, 50);
  const notificationPayload = JSON.stringify({ title, body, link, kind });

  const response = await fetch(`${supabaseUrl}/rest/v1/push_subscriptions?select=user_id,endpoint,keys`, {
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
  });
  if (!response.ok) {
    return new Response("Could not read push subscriptions", { status: 502, headers: corsHeaders });
  }

  const subscriptions = await response.json();
  const preferencesResponse = await fetch(
    `${supabaseUrl}/rest/v1/user_preferences?select=user_id,notif_prefs`,
    {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    },
  );
  const preferences = preferencesResponse.ok ? await preferencesResponse.json() : [];
  const preferenceByUser = new Map(
    preferences.map((item: { user_id: string; notif_prefs: Record<string, boolean> }) => [
      item.user_id,
      item.notif_prefs || {},
    ]),
  );
  let sent = 0;
  let failed = 0;
  let gone = 0;

  for (const subscription of subscriptions) {
    const prefs = preferenceByUser.get(subscription.user_id) as Record<string, boolean> | undefined;
    if (prefs && prefs[kind] === false) continue;
    try {
      await webpush.sendNotification(subscription, notificationPayload);
      sent++;
      await logDispatch(supabaseUrl, serviceRoleKey, subscription.endpoint, "sent");
    } catch (error: unknown) {
      const statusCode =
        typeof error === "object" && error && "statusCode" in error
          ? Number((error as { statusCode?: number }).statusCode)
          : 500;
      if (statusCode === 404 || statusCode === 410) {
        gone++;
        await removeSubscription(supabaseUrl, serviceRoleKey, subscription.endpoint);
        await logDispatch(supabaseUrl, serviceRoleKey, subscription.endpoint, "gone");
      } else {
        failed++;
        await logDispatch(supabaseUrl, serviceRoleKey, subscription.endpoint, "failed", String(statusCode));
      }
    }
  }

  return new Response(JSON.stringify({ sent, failed, gone }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});

async function removeSubscription(supabaseUrl: string, serviceRoleKey: string, endpoint: string) {
  await fetch(`${supabaseUrl}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`, {
    method: "DELETE",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
    },
  });
}

async function logDispatch(
  supabaseUrl: string,
  serviceRoleKey: string,
  endpoint: string,
  status: "sent" | "failed" | "gone",
  errorCode?: string,
) {
  await fetch(`${supabaseUrl}/rest/v1/push_dispatch_log`, {
    method: "POST",
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ endpoint, status, error_code: errorCode || null }),
  });
}
