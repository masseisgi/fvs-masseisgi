set -e
echo "===== MGI PRO v116 · Voz natural do Sigi ====="
gcloud config set project mgi-pro >/dev/null 2>&1
VD=""; for f in $(grep -rl --include=index.js "exports.sigiVoz" ~ 2>/dev/null | grep -v node_modules); do VD=$(dirname "$f"); break; done
[ -z "$VD" ] && { echo "ERRO: pasta da funcao sigiVoz nao encontrada"; exit 1; }
cd "$VD"; echo "pasta da voz: $VD"; cp index.js index.js.antes-v116-$(date +%s)
cp /tmp/fisc/funcao_index.js index.js; [ -f alertas-core.cjs ] && cp /tmp/fisc/funcao_alertas-core.cjs alertas-core.cjs
node --check index.js && echo "SINTAXE VOZ OK"
RTV=$(gcloud functions describe sigiVoz --region=southamerica-east1 --format='value(buildConfig.runtime)'); echo "runtime: $RTV"
gcloud functions deploy sigiVoz --gen2 --region=southamerica-east1 --runtime=$RTV --source=. --entry-point=sigiVoz --trigger-http --set-secrets=ELEVENLABS_KEY=ELEVENLABS_KEY:latest --memory=256Mi --timeout=60s --max-instances=3 --quiet 2>&1 | grep -E "^state:|ERROR"; echo "fim sigiVoz"
gcloud run services update sigivoz --region=southamerica-east1 --no-invoker-iam-check --quiet >/dev/null 2>&1 && echo "sigivoz liberada"
echo "===== TESTE ====="; curl -s -X POST -H 'Content-Type: application/json' -d '{"data":{}}' https://southamerica-east1-mgi-pro.cloudfunctions.net/sigiVoz; echo
echo "===== FIM ====="
