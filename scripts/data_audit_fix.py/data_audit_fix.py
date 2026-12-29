import json,os
ROOT=os.getcwd()
SKIP={".git","node_modules",".github"}
NONNEG=("price","amount","count","qty","quantity","balance","total","value","cost","fee","volume")
RATIO=("rate","ratio","percent","pct","share")
stats={"files":0,"dup_removed":0,"sign_fixed":0,"ratio_clamped":0,"html_as_json":0}
def fix(node):
    if isinstance(node,list):
        seen=set();out=[]
        for item in node:
            item=fix(item)
            key=json.dumps(item,sort_keys=True,ensure_ascii=False) if isinstance(item,(dict,list)) else None
            if key is not None:
                if key in seen:
                    stats["dup_removed"]+=1;continue
                seen.add(key)
            out.append(item)
        return out
    if isinstance(node,dict):
        for k,v in list(node.items()):
            lk=k.lower()
            if isinstance(v,(int,float)) and not isinstance(v,bool):
                if v<0 and any(s in lk for s in NONNEG) and not any(s in lk for s in ("change","diff","return")):
                    node[k]=abs(v);stats["sign_fixed"]+=1;continue
                if v>100 and any(s in lk for s in RATIO):
                    node[k]=100;stats["ratio_clamped"]+=1;continue
            node[k]=fix(v)
        return node
    return node
for dirpath,dirs,files in os.walk(ROOT):
    dirs[:]=[d for d in dirs if d not in SKIP]
    for fn in files:
        if not fn.endswith(".json"):continue
        path=os.path.join(dirpath,fn)
        raw=open(path,encoding="utf-8",errors="replace").read()
        if raw.lstrip().startswith("<"):
            os.rename(path,path+".invalid.html")
            open(path,"w",encoding="utf-8").write("{}\n")
            stats["html_as_json"]+=1;print("HTML-as-JSON",os.path.relpath(path,ROOT));continue
        try:data=json.loads(raw)
        except Exception as e:
            print("parse fail",os.path.relpath(path,ROOT),e);continue
        before=json.dumps(data,sort_keys=True,ensure_ascii=False)
        data=fix(data)
        if json.dumps(data,sort_keys=True,ensure_ascii=False)!=before:
            with open(path,"w",encoding="utf-8") as f:
                json.dump(data,f,ensure_ascii=False,indent=2);f.write("\n")
            stats["files"]+=1;print("fixed",os.path.relpath(path,ROOT))
print(stats)

import re,sys
MODE=sys.argv[1] if len(sys.argv)>1 else 'common'
TODAY='2026-12-29'
cstats={'sdk':0,'font':0,'header':0,'mypage':0,'expired':0,'hotdeal':0,'files':0}
def clean_list(node,path):
    if isinstance(node,list):
        out=[]
        for it in node:
            if isinstance(it,dict):
                if MODE=='calendar':
                    exp=[str(it[k])[:10] for k in it if k.lower() in ('enddate','expiresat','expiry','validuntil','end_date') and it[k]]
                    if exp and max(exp)<TODAY:
                        cstats['expired']+=1;continue
                if MODE=='cart' and 'hotdeal' in path.lower():
                    p=it.get('price',it.get('salePrice',it.get('amount')))
                    if p in (None,'',0,'0'):
                        cstats['hotdeal']+=1;continue
            out.append(clean_list(it,path))
        return out
    if isinstance(node,dict):
        return {k:clean_list(v,path) for k,v in node.items()}
    return node
if MODE in ('calendar','cart'):
    for dirpath,dirs,files in os.walk(ROOT):
        dirs[:]=[d for d in dirs if d not in SKIP]
        for fn in files:
            if not fn.endswith('.json'):continue
            path=os.path.join(dirpath,fn)
            try:data=json.load(open(path,encoding='utf-8'))
            except Exception:continue
            before=json.dumps(data,sort_keys=True,ensure_ascii=False)
            data=clean_list(data,path)
            if json.dumps(data,sort_keys=True,ensure_ascii=False)!=before:
                json.dump(data,open(path,'w',encoding='utf-8'),ensure_ascii=False,indent=2)
                cstats['files']+=1;print('special fixed',os.path.relpath(path,ROOT))
else:
    for dirpath,dirs,files in os.walk(ROOT):
        dirs[:]=[d for d in dirs if d not in SKIP]
        for fn in files:
            if not fn.endswith(('.html','.css','.js')):continue
            path=os.path.join(dirpath,fn)
            s=open(path,encoding='utf-8',errors='replace').read();orig=s
            s,n=re.subn(r'lets-auth\.js\?v=[0-9a-zA-Z]+','lets-auth.js?v=20261224a',s);cstats['sdk']+=n
            s,n=re.subn(r'font-weight\s*:\s*(100|200)\b','font-weight:300',s);cstats['font']+=n
            s,n=re.subn(r'font-weight\s*:\s*lighter\b','font-weight:400',s);cstats['font']+=n
            s,n=re.subn(r'((?:\.site-header|\.app-header|header)[^{]*\{[^}]*?)border-radius\s*:[^;}]+;?',r'\1',s);cstats['header']+=n
            if fn=='index.html' and 'lets-auth' in s and 'me.html' not in s and ('bottom' in s or 'tab-bar' in s or 'nav' in s):
                app=os.path.basename(ROOT)
                s=s.replace('</body>','<a href="https://pyw31337.github.io/lets/me.html?app='+app+'" style="position:fixed;right:16px;bottom:76px;z-index:9999;background:#fff;border:1px solid #e5e8eb;border-radius:999px;padding:8px 14px;font-size:13px;color:#191f28;text-decoration:none">My Page</a></body>')
                cstats['mypage']+=1
            if s!=orig:
                open(path,'w',encoding='utf-8').write(s);cstats['files']+=1;print('common fixed',os.path.relpath(path,ROOT))
print(cstats)
