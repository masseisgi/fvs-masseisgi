import sys,re
p=sys.argv[1]; s=open(p).read()
bloco=open(sys.argv[2]).read()
if "exports.fiscalDados" in s:
    if "/* FISCAL-INICIO */" in s:
        a=s.index("/* FISCAL-INICIO */"); b=s.index("/* FISCAL-FIM */")+len("/* FISCAL-FIM */"); s=s[:a]+bloco.strip()+s[b:]
    else:
        m=s.index("MGI PRO · FISCALIZAÇÃO (v107)"); a=s.rfind("\n// ═",0,m); a=s.rfind("\n",0,a) if s[a-1:a]=="═" else a
        e=s.index("exports.listarAcessosFiscal"); e=s.index("\n});",e)+4; s=s[:a]+"\n"+bloco.strip()+s[e:]
    open(p,"w").write(s); print("INDEX_OK (bloco da fiscalizacao atualizado)")
else:
    def troca(a,b,nome):
        global s
        if a not in s: print("TRECHO NAO ENCONTRADO:",nome); sys.exit(2)
        s=s.replace(a,b,1)
    troca('papel: (req.data && req.data.papel === "fiscal") ? "fiscal" : "membro",',
          'papel: (req.data && req.data.papel === "fiscal") ? "fiscal" : "membro",\n    obraId: (req.data && req.data.papel === "fiscal" && req.data.obraId) ? String(req.data.obraId).slice(0,120) : null,\n    obraNome: (req.data && req.data.papel === "fiscal" && req.data.obraNome) ? String(req.data.obraNome).slice(0,160) : "",\n    acessoAte: (req.data && req.data.papel === "fiscal" && Number(req.data.acessoAte) > Date.now()) ? Number(req.data.acessoAte) : null,\n    nomeFiscal: (req.data && req.data.papel === "fiscal" && req.data.nomeFiscal) ? String(req.data.nomeFiscal).slice(0,80) : "",',
          "criarConvite (campos do fiscal)")
    # fiscal não ocupa vaga de usuário do plano
    if 'if(lim !== null){' in s:
        s=s.replace('if(lim !== null){','if(lim !== null && !(req.data && req.data.papel === "fiscal")){',1)
    s=s.replace('if(membros.size >= lim)','if(membros.docs.filter(x => x.data().role !== "fiscal").length >= lim)',1)
    troca('vinculadoEm: admin.firestore.FieldValue.serverTimestamp(), convite: codigo',
          'vinculadoEm: admin.firestore.FieldValue.serverTimestamp(), convite: codigo,\n      obraId: cv.papel === "fiscal" ? (cv.obraId || null) : null, obraNome: cv.papel === "fiscal" ? (cv.obraNome || "") : "",\n      acessoAte: cv.papel === "fiscal" ? (cv.acessoAte || null) : null',
          "aceitarConvite (obra e validade)")
    troca('role: d.data().role || "membro" }))',
          'role: d.data().role || "membro", obraNome: d.data().obraNome || "", acessoAte: (d.data().acessoAte && d.data().acessoAte.toMillis) ? d.data().acessoAte.toMillis() : (d.data().acessoAte || null), ultimoAcesso: d.data().ultimoAcessoMs || null }))',
          "listarEquipe (obra e validade)")
    s=s.rstrip()+"\n"+bloco
    open(p,"w").write(s); print("INDEX_OK")
