// ── ENCRIPTAÇÃO DE CREDENCIAIS DE INTEGRAÇÕES ────────────────────────
// As credenciais de telemetria/email (Cartrack, IMAP, OAuth) ficavam
// gravadas em texto simples em integracoes_telemetria.credenciais e
// integracoes_email.tokens — só a encriptação de disco do Postgres
// gerido protegia isso. Isto encripta-as com AES-GCM antes de gravar,
// usando uma chave que só existe nos segredos das Edge Functions
// (CREDENCIAIS_ENC_KEY) — nunca na base de dados, por isso um dump da
// BD sozinho não chega para ler as credenciais.
//
// Formato gravado: um único texto, base64 de (iv de 12 bytes + texto
// cifrado). AES-GCM inclui a autenticação — um valor alterado ou gerado
// sem a chave certa falha a desencriptar em vez de devolver lixo.

const CHAVE_B64 = Deno.env.get("CREDENCIAIS_ENC_KEY") ?? "";

async function obterChave(): Promise<CryptoKey> {
  if (!CHAVE_B64) throw new Error("CREDENCIAIS_ENC_KEY não está configurada nos segredos das Edge Functions.");
  const bruta = Uint8Array.from(atob(CHAVE_B64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("raw", bruta, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function encriptarCredenciais(dados: unknown): Promise<string> {
  const chave = await obterChave();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plano = new TextEncoder().encode(JSON.stringify(dados));
  const cifrado = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, chave, plano));
  const combinado = new Uint8Array(iv.length + cifrado.length);
  combinado.set(iv, 0);
  combinado.set(cifrado, iv.length);
  return btoa(String.fromCharCode(...combinado));
}

export async function desencriptarCredenciais<T = Record<string, unknown>>(valor: string): Promise<T> {
  const chave = await obterChave();
  const combinado = Uint8Array.from(atob(valor), (c) => c.charCodeAt(0));
  const iv = combinado.slice(0, 12);
  const cifrado = combinado.slice(12);
  const plano = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, chave, cifrado);
  return JSON.parse(new TextDecoder().decode(plano));
}
