const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "600",
};

function jsonResponse(body, status) {
  return Response.json(body, { status, headers: corsHeaders });
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed" }, 405);
    }

    if (!env.STRATZ_TOKEN) {
      return jsonResponse({ error: "STRATZ token is not configured" }, 500);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON" }, 400);
    }

    if (!body || typeof body.query !== "string" || !body.query.trim()) {
      return jsonResponse({ error: "GraphQL query is required" }, 400);
    }

    try {
      const upstream = await fetch("https://api.stratz.com/graphql", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${env.STRATZ_TOKEN}`,
          "User-Agent": "STRATZ_API",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12000),
      });

      const headers = new Headers(corsHeaders);
      headers.set("Content-Type", upstream.headers.get("Content-Type") ?? "application/json");
      const responseBody = upstream.body ? await upstream.arrayBuffer() : null;
      return new Response(responseBody, { status: upstream.status, headers });
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        return jsonResponse({ error: "STRATZ timed out" }, 504);
      }
      return jsonResponse({ error: "STRATZ is unavailable" }, 502);
    }
  },
};
