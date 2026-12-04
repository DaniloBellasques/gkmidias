// Sobe uma Edge Function de verdade (Deno) numa porta escolhida: deno run -A funcao.ts <nome> <porta>
const [nome, porta] = Deno.args;
const original = Deno.serve.bind(Deno);
// deno-lint-ignore no-explicit-any
(Deno as any).serve = (handler: any) => original({ port: Number(porta), onListen: () => console.log(`${nome} em ${porta}`) }, handler);
await import(new URL(`../../supabase/functions/${nome}/index.ts`, import.meta.url).href);
