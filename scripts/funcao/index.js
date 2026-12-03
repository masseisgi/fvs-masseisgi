// MGI PRO · envio das notificações (Cloud Function agendada, roda dentro do Firebase, sem chave)
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { logger } = require("firebase-functions");
const admin = require("firebase-admin");
const AL = require("./alertas-core.cjs");
admin.initializeApp();

// v100: cada registro da obra é um documento em dados/{empresa}/registros; junta com as listas antigas do documento principal
function _verR(x) { let v = 0; ["atualizadoEm", "savedAt", "criadoEm", "em"].forEach(k => { const t = x && x[k]; const n = typeof t === "string" ? Date.parse(t) || 0 : (t && t.toMillis ? t.toMillis() : (+t || 0)); if (n > v) v = n; }); return v; }
async function juntarRegistros(ref, D) {
  try {
    const rs = await ref.collection("registros").get();
    rs.forEach(x => { const r = x.data(); if (!r || !r.lista || !r.d || !r.d.id) return; const L = D[r.lista] = Array.isArray(D[r.lista]) ? D[r.lista] : [];
      const i = L.findIndex(y => y && y.id === r.d.id); if (i < 0) L.push(r.d); else if (_verR(r.d) >= _verR(L[i])) L[i] = r.d; });
  } catch (e) { logger.warn("registros", ref.id, e.message); }
  return D;
}
async function enviar() {
  const db = admin.firestore();
  const agora = Date.now();
  const b = AL.brt(agora);
  if (b.h < 7 || b.h >= 21) return "fora do horário";
  const docs = await db.collection("dados").get();
  let total = 0;
  for (const doc of docs.docs) {
    const D = doc.data() || {};
    const notif = (D.notif || []).filter(x => x && !(D.removidos || {})[x.id]);
    const pessoas = notif.filter(x => x.tipo === "pessoa");
    const aparelhos = notif.filter(x => x.tipo === "aparelho" && x.push && x.token);
    if (!aparelhos.length) continue;
    await juntarRegistros(doc.ref, D); // v100: diários, FVS, auditorias, DDS, liberações e materiais ficam em dados/{empresa}/registros
    const refEnv = db.collection("notifEnvio").doc(doc.id);
    const env = (await refEnv.get()).data() || {};
    const enviados = env.enviados || {};
    const ultimo = env.ultimo || 0;
    const ruins = new Set(env.tokensRuins || []);
    const porPessoa = {};
    for (const a of aparelhos) { if (ruins.has(a.token)) continue; const k = a.uid || a.email; (porPessoa[k] = porPessoa[k] || { email: a.email, tokens: [] }).tokens.push(a.token); }
    for (const [k, p] of Object.entries(porPessoa)) {
      const pref = pessoas.find(x => x.uid === k || x.id === k || x.email === p.email) || {};
      const prefs = Object.assign({ nc: true, dds: true, diario: true, lib: true, rasc: true, mat: true, novo: false, venc: true }, pref.prefs || {});
      const ja = enviados[k] || (enviados[k] = {});
      const A = AL.calcular(D, agora, ultimo, p.email).filter(a => prefs[a.tipo] !== false && !ja[a.chave]);
      if (!A.length) continue;
      const empresa = (D.empresaCfg && D.empresaCfg.nome) || "";
      const msgs = A.length > 3
        ? [{ titulo: "🔔 " + A.length + " avisos no MGI PRO", corpo: A.slice(0, 3).map(a => a.titulo).join(" · "), chave: "resumo|" + agora, url: "app.html", wa: AL.textoWhats(A, empresa) }]
        : A.map(a => Object.assign({}, a, { wa: AL.textoWhats([a], empresa) }));
      for (const m of msgs) {
        const r = await admin.messaging().sendEachForMulticast({
          tokens: p.tokens,
          data: { title: m.titulo, body: m.corpo, url: m.url || "app.html", tag: String(m.chave).slice(0, 60), wa: String(m.wa || "").slice(0, 1500) },
          webpush: { headers: { Urgency: "high", TTL: "21600" } }
        });
        r.responses.forEach((x, i) => { const c = (x.error && x.error.code) || ""; if (!x.success && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(c)) ruins.add(p.tokens[i]); });
        total += r.successCount;
      }
      A.forEach(a => { ja[a.chave] = agora; });
    }
    for (const k of Object.keys(enviados)) for (const c of Object.keys(enviados[k])) if (agora - enviados[k][c] > 10 * 864e5) delete enviados[k][c];
    await refEnv.set({ enviados, ultimo: agora, tokensRuins: [...ruins].slice(-200), atualizadoEm: admin.firestore.FieldValue.serverTimestamp() });
  }
  return "enviadas: " + total;
}

exports.mgiAlertas = onSchedule({ schedule: "every 30 minutes", timeZone: "America/Sao_Paulo", region: "southamerica-east1", memory: "256MiB", timeoutSeconds: 120 }, async () => {
  const r = await enviar();
  logger.info("MGI alertas: " + r);
});

// ───────── Sigi: saudação com a voz do Thiago falando o nome da pessoa, da empresa e da obra ─────────
// A chave do ElevenLabs fica no Secret Manager (ELEVENLABS_KEY). Cada fala é gerada uma vez e guardada no Storage.
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const crypto = require("crypto");
const ELEVEN = defineSecret("ELEVENLABS_KEY");
let vozId = null, modeloId = null;
function limpa(s) { return String(s || "").replace(/[^\p{L}\p{N} .,&/º°ª()-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60); }
exports.sigiVoz = onCall({ region: "southamerica-east1", secrets: [ELEVEN], memory: "256MiB", timeoutSeconds: 60, maxInstances: 3 }, async (req) => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Entre no app.");
  const d = req.data || {};
  const turno = ["bom-dia", "boa-tarde", "boa-noite"].includes(d.turno) ? d.turno : "bom-dia";
  const db = admin.firestore();
  const u = (await db.collection("usuarios").doc(req.auth.uid).get()).data() || {};
  const t = u.tenantId; if (!t) throw new HttpsError("permission-denied", "Usuário sem empresa.");
  const emp = (await db.collection("empresas").doc(t).get()).data() || {};
  const dados = (await db.collection("dados").doc(t).get()).data() || {};
  const obra = (dados.obras || []).find(o => o && o.id === d.obraId);
  const nome = limpa(String(u.nome || "").split(/\s+/)[0]), en = limpa(emp.nome).replace(/[\s,]+(ltda\.?|s\.?\/?a\.?|eireli|me|epp)\.?$/i, ""), on = limpa(obra && obra.nome);
  const saud = { "bom-dia": "Bom dia", "boa-tarde": "Boa tarde", "boa-noite": "Boa noite" }[turno];
  const texto = saud + (nome ? ", " + nome : "") + "! " + (en ? "Que bom te ver por aqui " + (/^(cons[oó]rcio|grupo|instituto|servi[cç]o|departamento|sindicato|banco|escrit[oó]rio|condom[ií]nio|munic[ií]pio|governo|sistema|centro|hospital|col[eé]gio)\b/i.test(en) ? "no " : "na ") + en + ". " : "") + "Bora deixar " + (on ? "a obra " + on : "a obra") + " tudo conforme" + (turno === "boa-noite" ? "" : " hoje") + "?";
  const hash = crypto.createHash("sha1").update(texto).digest("hex").slice(0, 24);
  const arq = admin.storage().bucket().file("sigi-voz/" + t + "/" + hash + ".mp3");
  const [existe] = await arq.exists();
  if (existe) { const [buf] = await arq.download(); return { texto, audio: buf.toString("base64"), cache: true }; }
  // proteção dos créditos: no máximo 40 falas novas por empresa por dia
  const ref = db.collection("sigiVoz").doc(t), hoje = new Date().toISOString().slice(0, 10);
  const c = (await ref.get()).data() || {}; const n = c.dia === hoje ? (c.n || 0) : 0;
  if (n >= 40) throw new HttpsError("resource-exhausted", "Limite diário de falas novas.");
  await ref.set({ dia: hoje, n: n + 1 }, { merge: true });
  const key = ELEVEN.value(), H = { "xi-api-key": key };
  if (!vozId) { const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: H }); const j = await r.json(); const v = (j.voices || []).find(v => /thiago massei/i.test(v.name || "")); if (!v) throw new HttpsError("not-found", "Voz Thiago Massei não encontrada."); vozId = v.voice_id; }
  if (!modeloId) { modeloId = "eleven_multilingual_v2"; try { const r = await fetch("https://api.elevenlabs.io/v1/models", { headers: H }); const M = await r.json(); const m = (Array.isArray(M) ? M : []).find(m => m.can_do_text_to_speech && /v4/i.test((m.model_id || "") + " " + (m.name || ""))); if (m) modeloId = m.model_id; } catch (e) {} }
  const r = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + vozId + "?output_format=mp3_44100_64", { method: "POST", headers: Object.assign({ "Content-Type": "application/json", accept: "audio/mpeg" }, H), body: JSON.stringify({ text: texto, model_id: modeloId, voice_settings: { stability: 0.41, similarity_boost: 0.75 } }) });
  if (!r.ok) { logger.warn("sigiVoz ElevenLabs " + r.status + " " + (await r.text()).slice(0, 200)); throw new HttpsError("unavailable", "Voz indisponível agora."); }
  const buf = Buffer.from(await r.arrayBuffer());
  await arq.save(buf, { contentType: "audio/mpeg", resumable: false });
  return { texto, audio: buf.toString("base64"), cache: false };
});
