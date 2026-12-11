set -e
echo "===== MGI PRO v108 · Fiscalização e voz do Sigi ====="
IDX=""; for f in ~/mgi-pagamento/index.js ~/functions/index.js ~/mgi-pro/functions/index.js ~/*/index.js ~/*/functions/index.js; do [ -f "$f" ] && grep -q "exports.criarConvite" "$f" && { IDX="$f"; break; }; done
[ -z "$IDX" ] && { echo "ERRO: index.js com criarConvite nao encontrado"; exit 1; }
DIR=$(dirname "$IDX"); cd "$DIR"; echo "pasta: $DIR"
cp index.js index.js.antes-fiscal-$(date +%s)
python3 /tmp/fisc/patch_fiscal.py index.js /tmp/fisc/fiscal_functions.js
node --check index.js && echo "SINTAXE OK"
gcloud config set project mgi-pro >/dev/null 2>&1
RT=$(gcloud functions describe criarConvite --region=southamerica-east1 --format='value(buildConfig.runtime)'); echo "runtime: $RT"
dep(){ gcloud functions deploy $1 --gen2 --region=southamerica-east1 --runtime=$RT --source=. --entry-point=$1 --trigger-http --quiet $2 2>&1 | grep -E "^state:|ERROR" ; echo "fim $1"; }
dep criarConvite; dep aceitarConvite; dep listarEquipe
dep fiscalDados "--memory=512Mi --timeout=60s"; dep fiscalAcao; dep listarAcessosFiscal
for s in criarconvite aceitarconvite listarequipe fiscaldados fiscalacao listaracessosfiscal; do gcloud run services update $s --region=southamerica-east1 --no-invoker-iam-check --quiet >/dev/null 2>&1 && echo "$s liberada"; done
echo "===== REGRAS ====="
T=$(gcloud auth print-access-token); H=(-H "Authorization: Bearer $T" -H "x-goog-user-project: mgi-pro" -H "Content-Type: application/json")
B=https://firebaserules.googleapis.com/v1/projects/mgi-pro
RS=$(curl -s "${H[@]}" $B/releases/cloud.firestore | python3 -c 'import json,sys;print(json.load(sys.stdin)["rulesetName"])')
curl -s "${H[@]}" https://firebaserules.googleapis.com/v1/$RS > /tmp/fisc_regras.json
cp /tmp/fisc_regras.json ~/regras-antes-fiscal-$(date +%s).json
set +e; python3 /tmp/fisc/patch_regras.py /tmp/fisc_regras.json; RC=$?; set -e
if [ $RC -eq 0 ]; then
  NR=$(curl -s "${H[@]}" -X POST -d @/tmp/fisc_regras_nova.json $B/rulesets | python3 -c 'import json,sys;d=json.load(sys.stdin);print(d.get("name","ERRO "+json.dumps(d)[:600]))')
  case "$NR" in ERRO*) echo "$NR";; *) curl -s "${H[@]}" -X PATCH -d "{\"release\":{\"name\":\"projects/mgi-pro/releases/cloud.firestore\",\"rulesetName\":\"$NR\"}}" $B/releases/cloud.firestore | grep -o '"rulesetName": "[^"]*"';; esac
fi
echo "===== VOZ DO SIGI ====="
VD=""; for f in $(grep -rl --include=index.js "exports.sigiVoz" ~ 2>/dev/null | grep -v node_modules); do VD=$(dirname "$f"); break; done
if [ -n "$VD" ]; then
  cd "$VD"; echo "pasta da voz: $VD"; cp index.js index.js.antes-v108-$(date +%s)
  cp /tmp/fisc/funcao_index.js index.js; [ -f alertas-core.cjs ] && cp /tmp/fisc/funcao_alertas-core.cjs alertas-core.cjs
  node --check index.js && echo "SINTAXE VOZ OK"
  RTV=$(gcloud functions describe sigiVoz --region=southamerica-east1 --format='value(buildConfig.runtime)'); echo "runtime: $RTV"
  gcloud functions deploy sigiVoz --gen2 --region=southamerica-east1 --runtime=$RTV --source=. --entry-point=sigiVoz --trigger-http --set-secrets=ELEVENLABS_KEY=ELEVENLABS_KEY:latest --memory=256Mi --timeout=60s --max-instances=3 --quiet 2>&1 | grep -E "^state:|ERROR"; echo "fim sigiVoz"
  gcloud run services update sigivoz --region=southamerica-east1 --no-invoker-iam-check --quiet >/dev/null 2>&1 && echo "sigivoz liberada"
else echo "AVISO: pasta da funcao sigiVoz nao encontrada (voz nao atualizada)"; fi
echo "===== TESTE ====="; for f in fiscalDados fiscalAcao listarAcessosFiscal sigiVoz; do curl -s -X POST -H 'Content-Type: application/json' -d '{"data":{}}' https://southamerica-east1-mgi-pro.cloudfunctions.net/$f; echo; done
echo "===== FIM ====="
