// Cotação de deslocamento: endereço → coordenadas → distância REAL de rota (OpenRouteService).
// Sem chave configurada ou endereço não encontrado → status "pending" (nunca inventa distância).
import { adminClient, cors, env, json, serve } from "../_shared/http.ts";

const ORS = "https://api.openrouteservice.org";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  let address = "";
  try {
    address = String((await req.json()).address ?? "").trim();
  } catch {
    return json({ error: "Corpo inválido" }, 400);
  }
  if (address.length < 8 || address.length > 300) return json({ error: "Informe o endereço completo" }, 400);

  const key = env("ORS_API_KEY");
  const db = adminClient();

  // até 30 consultas por hora por IP: protege a cota gratuita do OpenRouteService (o IP vira hash no banco)
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "sem-ip";
  const rl = await db.rpc("hit_rate_limit", { p_bucket: "deslocamento-ip", p_key: ip, p_max: 30, p_window_seconds: 3600 });
  if (rl.error) return json({ error: "Muitas consultas em pouco tempo. Tente de novo mais tarde." }, 429);
  const { data: cfg } = await db.from("travel_settings").select("enabled, method, origin_cep, base_lat, base_lng, per_km_cents").single();
  // cobrança desligada ou taxa fixa: não há distância a calcular (o valor sai do orçamento do servidor)
  if (!cfg?.enabled) return json({ status: "ok", feeCents: 0, rule: "desativado" });
  if (cfg.method === "fixed") return json({ status: "ok", rule: "taxa_fixa" });

  // CEP de origem novo: localiza uma vez e guarda as coordenadas da base
  if (key && cfg && (cfg.base_lat == null || cfg.base_lng == null) && cfg.origin_cep) {
    const o = new URL(`${ORS}/geocode/search/structured`);
    o.searchParams.set("api_key", key);
    o.searchParams.set("postalcode", `${cfg.origin_cep.slice(0, 5)}-${cfg.origin_cep.slice(5)}`);
    o.searchParams.set("country", "BR");
    o.searchParams.set("size", "1");
    const r = await fetch(o).catch(() => null);
    const f = r?.ok ? (await r.json())?.features?.[0] : null;
    if (f) {
      const [lng0, lat0] = f.geometry.coordinates as [number, number];
      cfg.base_lat = lat0;
      cfg.base_lng = lng0;
      await db.from("travel_settings").update({ base_lat: lat0, base_lng: lng0 }).eq("id", true);
    }
  }
  if (!key || !cfg?.base_lat || !cfg?.base_lng || cfg.per_km_cents == null) {
    return json({ status: "pending", reason: "Deslocamento ainda não configurado" });
  }

  // 1. geocodificação (limitada ao Brasil)
  const geoUrl = new URL(`${ORS}/geocode/search`);
  geoUrl.searchParams.set("api_key", key);
  geoUrl.searchParams.set("text", address);
  geoUrl.searchParams.set("boundary.country", "BR");
  geoUrl.searchParams.set("size", "1");
  const geoRes = await fetch(geoUrl);
  if (!geoRes.ok) return json({ status: "pending", reason: "Serviço de mapas indisponível" });
  const geo = await geoRes.json();
  const feat = geo?.features?.[0];
  if (!feat) return json({ status: "pending", reason: "Endereço não encontrado. Confira número, bairro e cidade." });
  const [lng, lat] = feat.geometry.coordinates as [number, number];
  const props = feat.properties ?? {};

  // 2. rota de carro base → evento
  const routeRes = await fetch(`${ORS}/v2/directions/driving-car`, {
    method: "POST",
    headers: { Authorization: key, "Content-Type": "application/json" },
    body: JSON.stringify({ coordinates: [[cfg.base_lng, cfg.base_lat], [lng, lat]] }),
  });
  if (!routeRes.ok) return json({ status: "pending", reason: "Não foi possível calcular a rota agora" });
  const route = await routeRes.json();
  const summary = route?.routes?.[0]?.summary;
  if (!summary || typeof summary.distance !== "number") return json({ status: "pending", reason: "Rota não encontrada" });

  const oneWayKm = Math.round((summary.distance / 1000) * 10) / 10;
  const oneWayMinutes = Math.ceil((summary.duration ?? 0) / 60);
  const state = typeof props.region_a === "string" ? props.region_a.slice(0, 2).toUpperCase() : null;

  const { data: tq, error } = await db
    .from("travel_quotes")
    .insert({
      address: props.label ?? address,
      city: props.locality ?? props.localadmin ?? null,
      state,
      lat,
      lng,
      one_way_km: oneWayKm,
      one_way_minutes: oneWayMinutes,
    })
    .select("id, address, one_way_km, one_way_minutes, city, state")
    .single();
  if (error) return json({ error: "Falha ao registrar cotação" }, 500);

  const { data: travel } = await db.rpc("compute_travel", { one_way_km: oneWayKm, quote_city: tq.city, quote_state: tq.state }).single();

  return json({
    status: (travel as { status: string })?.status ?? "pending",
    travelQuoteId: tq.id,
    resolvedAddress: tq.address,
    oneWayKm,
    oneWayMinutes,
    feeCents: (travel as { fee_cents: number })?.fee_cents ?? 0,
    rule: (travel as { rule: string })?.rule,
  });
});
