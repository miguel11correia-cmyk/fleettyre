// ── VALIDAÇÃO DE ENDEREÇOS DE REDE ───────────────────────────────────
// Usado antes de qualquer função ligar directamente a um "host"
// fornecido por quem chama (ex: email-imap-ligar) — sem isto, um
// utilizador autenticado podia apontar para um endereço interno
// (localhost, rede privada, metadata da cloud) em vez de um servidor
// externo real. Só cobre o caso óbvio (IP literal ou "localhost") —
// não resolve DNS, por isso um domínio que resolva para um IP interno
// ainda passa; mitiga o ataque preguiçoso, não é uma garantia completa.

export function enderecoInterno(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, "");

  if (h === "localhost" || h === "0.0.0.0" || h === "::1" || h === "::") return true;

  // IPv4 literal nos intervalos privados/loopback/link-local/metadata.
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const [a, b] = [parseInt(m[1]), parseInt(m[2])];
    if (a === 127) return true;                       // loopback
    if (a === 10) return true;                         // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true;   // 172.16.0.0/12
    if (a === 192 && b === 168) return true;            // 192.168.0.0/16
    if (a === 169 && b === 254) return true;            // link-local / metadata
    return false;
  }

  // IPv6 literal privado/link-local (fc00::/7, fe80::/10).
  if (/^f[cd][0-9a-f]{2}:/.test(h) || /^fe[89ab][0-9a-f]:/.test(h)) return true;

  return false;
}
