
/* FISCAL-INICIO */
// ═════════════════════════════════════════════════════════════════════════════
// MGI PRO · FISCALIZAÇÃO (v108/v112): só a obra liberada, assinatura, comentários,
// de acordo nas não conformidades, aviso no celular da equipe e histórico de acessos.
// ═════════════════════════════════════════════════════════════════════════════
const FISC_LISTAS = ["diarios","fvsSalvas","auditoriasSalvas","dds","liberacoes","materiais","medContratos","medLanc","medBoletins","fcEnsaios","fcCadastro","fcLigacoes","fcInterf","fcResid"];
const FISC_ACOES_LISTAS = ["diarios","fvsSalvas","liberacoes","medBoletins"];
function fiscRegDocId(k,id){ return k+"__"+String(id).replace(/[\/#\[\]\.]/g,"_").slice(0,400); }
function fiscMs(v){ if(!v) return null; if(typeof v === "number") return v; if(v.toMillis) return v.toMillis(); const n = Date.parse(v); return isNaN(n) ? null : n; }
async function fiscPerfil(auth){
  const ref = db.collection("usuarios").doc(auth.uid);
  const u = await ref.get();
  if(!u.exists) throw new HttpsError("failed-precondition", "Usuário sem empresa vinculada.");
  const eu = u.data();
  if(eu.role !== "fiscal") throw new HttpsError("permission-denied", "Função exclusiva do acesso de fiscalização.");
  const ate = fiscMs(eu.acessoAte);
  if(ate && ate < Date.now()){
    // remoção automática ao fim da validade
    await ref.delete();
    throw new HttpsError("permission-denied", "Seu acesso de consulta terminou em " + new Date(ate).toLocaleDateString("pt-BR", {timeZone:"America/Sao_Paulo"}) + ". Fale com a empresa para renovar.");
  }
  if(!eu.obraId) throw new HttpsError("permission-denied", "Seu acesso de consulta precisa ser renovado com a obra definida. Peça um novo convite à empresa.");
  return { ref, eu, ate };
}
// aviso no celular da equipe (respeita a escolha "Fiscalização" nas notificações de cada pessoa)
async function fiscPush(tid, titulo, corpo){
  try{
    const D = (await db.collection("dados").doc(tid).get()).data() || {};
    const notif = (D.notif || []).filter(x => x && !(D.removidos || {})[x.id]);
    const pessoas = notif.filter(x => x.tipo === "pessoa"), aps = notif.filter(x => x.tipo === "aparelho" && x.push && x.token);
    const env = (await db.collection("notifEnvio").doc(tid).get()).data() || {}; const ruins = new Set(env.tokensRuins || []);
    const tokens = [];
    aps.forEach(a => { if(ruins.has(a.token)) return; const k = a.uid || a.email; const p = pessoas.find(x => x.uid === k || x.id === k || x.email === a.email) || {}; if((p.prefs || {}).fisc === false) return; tokens.push(a.token); });
    const U = [...new Set(tokens)].slice(0, 500); if(!U.length) return 0;
    const r = await admin.messaging().sendEachForMulticast({ tokens: U, data: { title: titulo, body: corpo, url: "app.html", tag: "fisc-" + Date.now() }, webpush: { headers: { Urgency: "high", TTL: "21600" } } });
    return r.successCount;
  }catch(e){ console.warn("fiscPush", e.message); return 0; }
}
function fiscRotulo(lista, d){ const dt = x => x ? String(x).slice(0,10).split("-").reverse().join("/") : "";
  if(lista === "diarios") return "Diário de " + dt(d.data); if(lista === "fvsSalvas") return "FVS " + (d.serviceName || "") + (d.info && d.info.data ? " · " + dt(d.info.data) : ""); if(lista === "medBoletins") return "Boletim de medição nº " + (d.numero || "") + (d.fim ? " · até " + dt(d.fim) : ""); return "Liberação " + (d.frente || "") + (d.data ? " · " + dt(d.data) : ""); }
async function fiscLog(tenantId, auth, eu, extra){
  await db.collection("empresas").doc(tenantId).collection("acessosFiscal").add(Object.assign({
    uid: auth.uid, email: auth.token.email || "", nome: eu.nome || "", obraId: eu.obraId || null, obraNome: eu.obraNome || "",
    ms: Date.now(), em: admin.firestore.FieldValue.serverTimestamp()
  }, extra || {}));
}

// Dados da obra liberada para o fiscal (o fiscal não lê o banco direto)
exports.fiscalDados = onCall({ region: REGIAO_EQUIPE, memory: "512MiB", timeoutSeconds: 60 }, async (req) => {
  const auth = exigirLogin(req);
  const { ref, eu, ate } = await fiscPerfil(auth);
  const tid = eu.tenantId, ob = eu.obraId || null;
  const base = db.collection("dados").doc(tid);
  const [main, regs] = await Promise.all([ base.get(), base.collection("registros").get() ]);
  const d = main.exists ? main.data() : {};
  const rmv = d.removidos || {};
  const daObra = x => !ob || (x && (x.obraId || null) === ob);
  const out = {
    obras: (d.obras || []).filter(o => !ob || (o && o.id === ob)),
    empresaCfg: d.empresaCfg || null, criterios: d.criterios || {}, fichasCustom: d.fichasCustom || [],
    trechos: (d.trechos || []).filter(daObra), locais: (d.locais || []).filter(daObra),
    docsCtl: (d.docsCtl || []).filter(x => x && (!x.obraId || daObra(x)))
  };
  FISC_LISTAS.forEach(k => { out[k] = []; if(Array.isArray(d[k])) d[k].forEach(r => { if(r && r.id && !rmv[r.id] && daObra(r)) out[k].push(r); }); });
  regs.forEach(doc => { const x = doc.data(); if(!x || !x.lista || !x.d || !x.d.id || FISC_LISTAS.indexOf(x.lista) < 0) return;
    if(rmv[x.d.id] || !daObra(x.d)) return; const L = out[x.lista]; const i = L.findIndex(y => y && y.id === x.d.id); if(i < 0) L.push(x.d); else L[i] = x.d; });
  const ids = {}; FISC_LISTAS.forEach(k => out[k].forEach(r => { ids[r.id] = 1; }));
  out.acoesCtl = {}; Object.keys(d.acoesCtl || {}).forEach(key => { if(ids[String(key).split("|")[0]]) out.acoesCtl[key] = d.acoesCtl[key]; });
  // histórico de acessos: no máximo um registro a cada 30 minutos por fiscal
  const ult = Number(eu.ultimoAcessoMs || 0);
  if(Date.now() - ult > 30*60000){
    await ref.update({ ultimoAcessoMs: Date.now() });
    await fiscLog(tid, auth, eu, { acao: "consulta" });
  }
  return { dados: out, perfil: { obraId: ob, obraNome: eu.obraNome || "", acessoAte: ate || null, nome: eu.nome || "" } };
});

// Assinatura e comentário do fiscal em diário, FVS e liberação de frente
exports.fiscalAcao = onCall({ region: REGIAO_EQUIPE }, async (req) => {
  const auth = exigirLogin(req);
  const { eu } = await fiscPerfil(auth);
  const q = req.data || {}, acao = String(q.acao || ""), lista = String(q.lista || ""), id = String(q.id || "");
  if(FISC_ACOES_LISTAS.indexOf(lista) < 0 || !id) throw new HttpsError("invalid-argument", "Registro inválido.");
  const nome = String(q.nome || eu.nome || auth.token.name || auth.token.email || "Fiscalização").slice(0, 80);
  const ref = db.collection("dados").doc(eu.tenantId).collection("registros").doc(fiscRegDocId(lista, id));
  const res = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if(!s.exists) throw new HttpsError("not-found", "Este registro ainda não foi sincronizado pela equipe. Tente de novo mais tarde.");
    const x = s.data(), d = x.d || {};
    if(eu.obraId && (d.obraId || null) !== eu.obraId) throw new HttpsError("permission-denied", "Este registro não é da obra liberada para você.");
    const agora = new Date().toISOString();
    if(acao === "assinar"){
      const img = q.img;
      if(typeof img !== "string" || img.indexOf("data:image/") !== 0 || img.length > 350000) throw new HttpsError("invalid-argument", "Assinatura inválida.");
      if(d.assinFiscal && d.assinFiscal.img) throw new HttpsError("failed-precondition", "Este registro já foi assinado pela fiscalização.");
      d.assinFiscal = { nome, email: auth.token.email || "", uid: auth.uid, img, em: agora };
      if(lista === "diarios"){ d.signFiscalImg = img; d.signFiscal = nome; }
      if(lista === "liberacoes"){ d.assin = d.assin || {}; d.assin.fiscal = { nome, img, em: agora }; }
    } else if(acao === "comentar"){
      const t = String(q.texto || "").trim().slice(0, 1500);
      if(!t) throw new HttpsError("invalid-argument", "Escreva o comentário.");
      d.comentariosFiscal = (Array.isArray(d.comentariosFiscal) ? d.comentariosFiscal : []).concat([{ id: "cf_" + Date.now() + "_" + Math.random().toString(36).slice(2,6), autor: "fiscal", nome, email: auth.token.email || "", texto: t, em: agora }]).slice(-200);
    } else if(acao === "nc"){
      const k = String(q.k || ""), dec = q.decisao === "corrigir" ? "corrigir" : (q.decisao === "de_acordo" ? "de_acordo" : "");
      if(lista !== "fvsSalvas" || !k || !dec || !d.respostas || d.respostas[k] !== "NC") throw new HttpsError("invalid-argument", "Item não conforme inválido.");
      const prazo = /^\d{4}-\d{2}-\d{2}$/.test(String(q.prazo || "")) ? String(q.prazo) : "";
      if(dec === "corrigir" && !prazo) throw new HttpsError("invalid-argument", "Informe o prazo para a correção.");
      d.ncFiscal = Object.assign({}, d.ncFiscal || {}); d.ncFiscal[k] = { decisao: dec, prazo: dec === "corrigir" ? prazo : "", obs: String(q.obs || "").trim().slice(0, 600), nome, email: auth.token.email || "", em: agora };
    } else if(acao === "medItem"){
      // v112: fiscalização aprova ou glosa item do boletim de medição
      if(lista !== "medBoletins") throw new HttpsError("invalid-argument", "Boletim inválido.");
      if(d.status === "aprovado") throw new HttpsError("failed-precondition", "Este boletim já foi aprovado.");
      const it = String(q.itemId || ""), dec = q.decisao === "glosar" ? "glosar" : (q.decisao === "aprovar" ? "aprovar" : "");
      const linha = (Array.isArray(d.linhas) ? d.linhas : []).find(l => l && String(l.itemId) === it);
      if(!linha || !dec) throw new HttpsError("invalid-argument", "Item do boletim inválido.");
      let qg = 0; if(dec === "glosar"){ qg = Number(String(q.qtd || "0").replace(",", ".")); if(!(qg > 0) || qg > Number(linha.qtdPeriodo || 0) + 1e-9) throw new HttpsError("invalid-argument", "Quantidade glosada inválida."); if(!String(q.motivo || "").trim()) throw new HttpsError("invalid-argument", "Informe o motivo da glosa."); }
      d.fiscalItens = Object.assign({}, d.fiscalItens || {}); d.fiscalItens[it] = { decisao: dec, qtd: qg, motivo: String(q.motivo || "").trim().slice(0, 600), nome, email: auth.token.email || "", em: agora };
      d.historico = (Array.isArray(d.historico) ? d.historico : []).concat([{ em: agora, por: nome, papel: "fiscal", acao: dec === "glosar" ? "Glosa da fiscalização" : "Item aprovado pela fiscalização", item: String(linha.codigo || "") + " " + String(linha.desc || "").slice(0, 80), qtd: qg, motivo: String(q.motivo || "").trim().slice(0, 300) }]).slice(-400);
    } else if(acao === "medAprovar"){
      if(lista !== "medBoletins") throw new HttpsError("invalid-argument", "Boletim inválido.");
      d.status = "aprovado"; d.aprovadoFiscal = { nome, email: auth.token.email || "", em: agora };
      d.historico = (Array.isArray(d.historico) ? d.historico : []).concat([{ em: agora, por: nome, papel: "fiscal", acao: "Boletim aprovado pela fiscalização" }]).slice(-400);
    } else throw new HttpsError("invalid-argument", "Ação inválida.");
    d.atualizadoEm = agora;
    tx.update(ref, { d, v: Date.parse(agora), por: auth.token.email || "", em: admin.firestore.FieldValue.serverTimestamp() });
    return d;
  });
  await fiscLog(eu.tenantId, auth, eu, { acao, lista, registroId: id });
  const tit = { medItem: q.decisao === "glosar" ? "✂️ Fiscalização glosou item da medição" : "👍 Fiscalização aprovou item da medição", medAprovar: "✅ Fiscalização aprovou o boletim de medição", assinar: "✍️ Fiscalização assinou", comentar: "💬 Fiscalização comentou", nc: q.decisao === "corrigir" ? "🔧 Fiscalização pediu correção" : "👍 Fiscalização de acordo" }[acao] || "👁️ Fiscalização";
  const corpo = fiscRotulo(lista, res) + (acao === "comentar" ? ": " + String(q.texto || "").trim().slice(0, 120) : (acao === "nc" && q.decisao === "corrigir" ? " · prazo " + String(q.prazo || "").split("-").reverse().join("/") : "")) + " (" + (eu.obraNome || "obra") + ")";
  await fiscPush(eu.tenantId, tit, corpo);
  return { ok: true, d: res };
});

// Histórico de acessos da fiscalização (somente administrador)
exports.listarAcessosFiscal = onCall({ region: REGIAO_EQUIPE }, async (req) => {
  const auth = exigirLogin(req);
  const eu = await meuPerfil(auth.uid);
  if(eu.role !== "admin") throw new HttpsError("permission-denied", "Só o administrador vê o histórico de acessos.");
  const s = await db.collection("empresas").doc(eu.tenantId).collection("acessosFiscal").orderBy("ms", "desc").limit(200).get();
  return { acessos: s.docs.map(x => { const a = x.data(); return { email: a.email || "", nome: a.nome || "", obraNome: a.obraNome || "", acao: a.acao || "consulta", lista: a.lista || "", registroId: a.registroId || "", ms: a.ms || 0 }; }) };
});
/* FISCAL-FIM */
