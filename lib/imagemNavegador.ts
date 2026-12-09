// Utilitários de imagem que rodam no NAVEGADOR (reduzir foto antes de enviar, recortar a imagem gerada no tamanho do formato, POST em JSON).
export interface Imagem { base64: string; mime: string; url: string; nome: string }

/** Reduz a foto (lado maior e qualidade) até caber no limite do envio. */
export async function reduzir(arq: File | Blob, maxLado: number, limiteB64: number, nome: string): Promise<Imagem> {
  const bmp = await createImageBitmap(arq);
  const k = Math.min(1, maxLado / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  let b64 = "";
  for (const q of [0.88, 0.8, 0.7, 0.6, 0.5, 0.4]) { b64 = c.toDataURL("image/jpeg", q).split(",")[1]; if (b64.length <= limiteB64) break; }
  return { base64: b64, mime: "image/jpeg", url: URL.createObjectURL(arq), nome };
}

/** Recorta (cover) a imagem gerada para o tamanho exato do formato e devolve em JPEG. */
export async function ajustarAoTamanho(blob: Blob, largura: number, altura: number): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas"); c.width = largura; c.height = altura;
  const ctx = c.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, largura, altura);
  const k = Math.max(largura / bmp.width, altura / bmp.height), w = bmp.width * k, h = bmp.height * k;
  ctx.drawImage(bmp, (largura - w) / 2, (altura - h) / 2, w, h);
  return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("não consegui converter a imagem"))), "image/jpeg", 0.92));
}

export async function postarJson(url: string, corpo: any): Promise<any> {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(String(j?.erro || `erro ${r.status}`)), { desconectado: !!j?.desconectado, status: r.status });
  return j;
}
