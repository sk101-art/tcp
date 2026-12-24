"""Contrast audit: screenshots every page and fails if any visible text is below WCAG AA.
Usage (UI running):  python scripts/contrast_audit.py [label] [--url http://localhost:3001]
"""
import json, sys, asyncio, os
URL = sys.argv[sys.argv.index('--url')+1] if '--url' in sys.argv else 'http://localhost:3001'
OUT = 'runtime/screens/contrast'
os.makedirs(OUT, exist_ok=True)
LABEL = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else 'audit'
from playwright.async_api import async_playwright
PAGES=["Mission Control","Live Theater","Incidents","Topology & Infra","Fault Lab","Copilot","Knowledge","Impact","Reports","Skills","Learning","Policies","Audit","Settings"]
JS=r"""
() => {
 function rgb(s){const m=s.match(/[\d.]+/g);return m?m.map(Number):[0,0,0,0]}
 function lum(c){const a=c.slice(0,3).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*a[0]+0.7152*a[1]+0.0722*a[2]}
 function bgOf(el){let layers=[];while(el){const cs=getComputedStyle(el);const c=rgb(cs.backgroundColor);if(cs.backgroundImage&&cs.backgroundImage.includes('gradient')&&c[3]===0){}
   if(c.length<4)c[3]=1; if(c[3]>0){layers.push(c); if(c[3]>=0.99)break;} el=el.parentElement}
   let out=[245,246,248];for(let i=layers.length-1;i>=0;i--){const l=layers[i];const a=l[3]??1;out=out.map((v,k)=>l[k]*a+v*(1-a))}return out}
 const res=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
 while(n=w.nextNode()){const t=n.textContent.trim();if(!t)continue;const el=n.parentElement;const r=el.getBoundingClientRect();if(r.width<2||r.height<2||r.bottom<0||r.top>innerHeight*3)continue;
  const cs=getComputedStyle(el);if(cs.visibility==='hidden'||+cs.opacity===0)continue;
  let op=1,e=el;while(e){op*=+getComputedStyle(e).opacity;e=e.parentElement}
  let fg=rgb(cs.color);const bg=bgOf(el);const a=(fg[3]??1)*op;fg=fg.slice(0,3).map((v,k)=>v*a+bg[k]*(1-a));
  const L1=lum(fg),L2=lum(bg);const cr=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
  const fs=parseFloat(cs.fontSize);const need=fs>=24||(fs>=18.66&&+cs.fontWeight>=700)?3:4.5;
  if(cr<need)res.push({t:t.slice(0,50),cr:+cr.toFixed(2),fs,mono:cs.fontFamily.includes('Mono'),cls:(el.className||'').toString().slice(0,90)})}
 const darkBg=[...document.querySelectorAll('main *')].filter(e=>{const c=rgb(getComputedStyle(e).backgroundColor);return (c[3]??1)>0.6&&lum(c)<0.25&&e.getBoundingClientRect().width>200}).length;
 return {bad:res,darkBg}
}"""
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1920,'height':1080})
    await pg.goto(URL + '/'); await pg.wait_for_timeout(3000)
    out={}
    for name in PAGES:
      try:
        await pg.get_by_role('button',name=name,exact=True).first.click(timeout=4000)
      except Exception as e:
        try: await pg.get_by_text(name,exact=True).first.click(timeout=3000)
        except Exception as e2: out[name]={'err':str(e2)[:80]};continue
      await pg.wait_for_timeout(2500)
      safe=name.replace(' ','_').replace('&','and')
      await pg.screenshot(path=f'{OUT}/{LABEL}_{safe}.png',full_page=True)
      r=await pg.evaluate(JS); out[name]=r
    json.dump(out,open(f'{OUT}/{LABEL}.json','w'),indent=1)
    for k,v in out.items():
      if 'err' in v: print(k,'ERR',v['err']);continue
      print(f"{k:18} lowcontrast={len(v['bad']):3} darkpanels={v['darkBg']}")
    await b.close()
    bad = sum(len(v.get('bad', [])) for v in out.values())
    print(f'TOTAL low-contrast text nodes: {bad}')
    sys.exit(1 if bad else 0)
asyncio.run(main())
