import { answerChat } from "./chat.js";
import { rateLimit, requireAccess } from "./access.js";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api/chat") {
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: { allow: "POST" } });
      }
      if (request.method !== "POST") return json({ error: "Använd POST." }, 405);

      const access = await requireAccess(request, env, ctx);
      if (!access.ok) return access.response;

      const limited = await rateLimit(request, env, access.identity);
      if (!limited.ok) return json({ error: "Vänta en liten stund innan du frågar igen." }, 429);

      const result = await answerChat(request, env);
      if (result.error) return json({ error: result.error }, result.status || 500);
      return json({ answer: result.answer, links: result.links, grounded: result.grounded });
    }

    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Saknas", { status: 404 });
  },
};
