// Next.js chama onRequestError quando uma página, rota ou ação do SERVIDOR quebra. Guardamos só a mensagem limpa, a rota e o "digest"
// (identificador do erro) para a tela Saúde do Hub; nada de dados do pedido (cabeçalhos, cookies, corpo).
import type { Instrumentation } from "next";

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;   // a gravação usa o cliente do Supabase, que roda no Node
  try {
    const { registrarErro } = await import("./lib/saudeRegistro");
    const e = err as { message?: unknown; digest?: unknown } | null;
    const mensagem = e && typeof e === "object" && "message" in e ? String(e.message) : String(err);
    const digest = e && typeof e === "object" && "digest" in e ? String(e.digest) : undefined;
    await registrarErro({ origem: "servidor", mensagem, caminho: request?.path || context?.routePath || "/", digest });
  } catch { /* o monitor nunca derruba o pedido */ }
};
