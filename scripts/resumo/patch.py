# v100: o resumo mensal passa a ler também os registros separados (dados/{empresa}/registros)
import sys
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
a='    const d = doc.data(), cfg = d.empresaCfg || {};\n'
if 'collection("registros")' in s: print('ja aplicado'); sys.exit(0)
assert s.count(a)==1, 'linha nao encontrada'
s=s.replace(a,a+'''    try { (await doc.ref.collection("registros").get()).forEach(x => { const r = x.data(); if (r && r.lista && r.d && r.d.id) { const L = d[r.lista] = Array.isArray(d[r.lista]) ? d[r.lista] : []; const i = L.findIndex(y => y && y.id === r.d.id); if (i < 0) L.push(r.d); else L[i] = r.d; } }); } catch (e) { console.log("registros", doc.id, e.message); }
''')
open(p,'w',encoding='utf-8').write(s); print('ok')
