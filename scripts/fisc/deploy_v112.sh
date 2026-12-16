set -e
echo "===== MGI PRO v113 · Medição e controles de obra na fiscalização ====="
IDX=""; for f in ~/mgi-pagamento/index.js ~/functions/index.js ~/mgi-pro/functions/index.js ~/mgi-equipe/functions/index.js ~/*/index.js ~/*/functions/index.js; do [ -f "$f" ] && grep -q "exports.fiscalDados" "$f" && { IDX="$f"; break; }; done
[ -z "$IDX" ] && { echo "ERRO: index.js com fiscalDados nao encontrado"; exit 1; }
DIR=$(dirname "$IDX"); cd "$DIR"; echo "pasta: $DIR"
cp index.js index.js.antes-v112-$(date +%s)
python3 /tmp/fisc/patch_fiscal.py index.js /tmp/fisc/fiscal_functions.js
node --check index.js && echo "SINTAXE OK"
gcloud config set project mgi-pro >/dev/null 2>&1
RT=$(gcloud functions describe fiscalDados --region=southamerica-east1 --format='value(buildConfig.runtime)'); echo "runtime: $RT"
dep(){ gcloud functions deploy $1 --gen2 --region=southamerica-east1 --runtime=$RT --source=. --entry-point=$1 --trigger-http --quiet $2 2>&1 | grep -E "^state:|ERROR" ; echo "fim $1"; }
dep fiscalDados "--memory=512Mi --timeout=60s"; dep fiscalAcao
for s in fiscaldados fiscalacao; do gcloud run services update $s --region=southamerica-east1 --no-invoker-iam-check --quiet >/dev/null 2>&1 && echo "$s liberada"; done
echo "===== TESTE ====="; for f in fiscalDados fiscalAcao; do curl -s -X POST -H 'Content-Type: application/json' -d '{"data":{}}' https://southamerica-east1-mgi-pro.cloudfunctions.net/$f; echo; done
echo "===== FIM ====="
