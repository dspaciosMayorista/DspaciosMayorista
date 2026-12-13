// Llaves LOCALES de la pila real de #461 (GoTrue + PostgREST desechables). El secreto es fijo y solo existe en esta base descartable;
// nunca se usa fuera de loopback. Uso: node real_461_jwt.mjs anon|service|secreto
import { createHmac } from "node:crypto";
export const SECRETO = "real461-secreto-local-0123456789abcdef0123456789abcdef";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
export const firmar = (payload) => { const h = b64({ alg: "HS256", typ: "JWT" }), c = b64({ exp: 4102444800, ...payload }); return `${h}.${c}.${createHmac("sha256", SECRETO).update(`${h}.${c}`).digest("base64url")}`; };
export const ANON = firmar({ role: "anon", iss: "real461" });
export const SERVICE = firmar({ role: "service_role", iss: "real461" });
if (process.argv[1] && process.argv[1].endsWith("real_461_jwt.mjs")) {
  const que = process.argv[2];
  process.stdout.write(que === "anon" ? ANON : que === "service" ? SERVICE : SECRETO);
}
