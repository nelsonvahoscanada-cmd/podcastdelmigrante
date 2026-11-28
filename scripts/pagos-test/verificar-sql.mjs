/* Solo consultas de lectura (una sentencia SELECT/WITH, sin palabras de escritura) */
export function sqlSoloLectura(sql) {
  const s = String(sql).replace(/--.*$/gm, "").trim().toUpperCase();
  return /^(SELECT|WITH)\b/.test(s) && !/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|PRAGMA)\b/.test(s);
}
