import json,os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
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
