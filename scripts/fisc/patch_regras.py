import json,re,sys
d=json.load(open(sys.argv[1])); f=d["source"]["files"][0]; c=f["content"]; orig=c
if "role != 'fiscal'" in c and "obraId" in c and "fiscalLeitura" in c:
    print("REGRAS_JA_OK"); sys.exit(3)
if "function meuUsuario()" not in c: print("REGRAS: funcao meuUsuario nao encontrada"); sys.exit(2)
# 1) fiscal não lê o banco direto (só pela função fiscalDados)
linhas=c.split("\n"); dentro=False; mud=0
for i,l in enumerate(linhas):
    m=re.match(r"^(\s*)match /",l)
    if m:
        ind=len(m.group(1))
        if ind<=4: dentro = "/dados/" in l
    if dentro and "allow read" in l and "membro(" in l and "fiscal" not in l:
        linhas[i]=re.sub(r"membro\((\w+)\)",r"(membro(\1) && meuUsuario().role != 'fiscal' /*fiscalLeitura*/)",l); mud+=1
c="\n".join(linhas)
if not mud: print("REGRAS: linhas de leitura de /dados nao encontradas"); sys.exit(2)
# 2) ninguém altera a própria obra liberada nem a validade do acesso
a="&& request.resource.data.role == resource.data.role"
if a in c and "obraId" not in c:
    c=c.replace(a,a+"\n                    && request.resource.data.get('obraId', null) == resource.data.get('obraId', null)\n                    && request.resource.data.get('acessoAte', null) == resource.data.get('acessoAte', null)",1)
else: print("AVISO: trava de obra/validade no perfil nao aplicada (trecho diferente)")
json.dump({"source":{"files":[{"name":f["name"],"content":c}]}},open("/tmp/fisc_regras_nova.json","w"))
print("REGRAS_OK linhas_alteradas=%d"%mud)
