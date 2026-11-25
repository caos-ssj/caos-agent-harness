"""The public view of a lab that already showed its tasks must keep none of their words, on the page or on any canvas.

Read-only: every request that is not a GET is blocked. Usage: python tests/e2e_public_view.py [--url http://127.0.0.1:8793]
"""
import re
import sys
from playwright.sync_api import sync_playwright
HOOK="""(()=>{const live=window.__live=new Map();const P=CanvasRenderingContext2D.prototype;
const box=(c,x,y,w,h)=>{const m=c.getTransform();const p=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([a,b])=>[m.a*a+m.c*b+m.e,m.b*a+m.d*b+m.f]);const X=p.map(q=>q[0]),Y=p.map(q=>q[1]);return[Math.min(...X),Math.min(...Y),Math.max(...X),Math.max(...Y)]};
const wipe=(c,x,y,w,h)=>{const l=live.get(c.canvas);if(!l)return;const b=box(c,x,y,w,h);live.set(c.canvas,l.filter(t=>!(t.r>=b[0]-1&&t.x<=b[2]+1&&t.y>=b[1]-1&&t.y<=b[3]+1)))};
const ft=P.fillText;P.fillText=function(t,x,y,...r){const m=this.getTransform();const l=live.get(this.canvas)||[];const w=this.measureText(t).width*m.a,X=m.a*x+m.c*y+m.e,s=this.textAlign==='center'?X-w/2:this.textAlign==='right'?X-w:X;l.push({t:String(t),x:s,r:s+w,y:m.b*x+m.d*y+m.f});live.set(this.canvas,l);return ft.call(this,t,x,y,...r)};
const cr=P.clearRect;P.clearRect=function(...a){wipe(this,...a);return cr.apply(this,a)};
const fr=P.fillRect;P.fillRect=function(...a){if(this.globalAlpha===1)wipe(this,...a);return fr.apply(this,a)};
for(const k of['width','height']){const d=Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype,k);Object.defineProperty(HTMLCanvasElement.prototype,k,{...d,set(v){live.delete(this);d.set.call(this,v)}})}})()"""
URL = sys.argv[sys.argv.index('--url') + 1] if '--url' in sys.argv else 'http://127.0.0.1:8793'
failed = []
def words(tasks):
    out=set()
    for t in tasks:
        for s in (t.get('title') or '',t['text'],t.get('criteria') or '',t.get('review_note') or ''):
            w=re.sub(r'\s+',' ',s).strip(); ws=w.split(' ')
            for i in range(len(ws)-2):
                g=' '.join(ws[i:i+3])
                if len(g)>=14: out.add(g.lower())
    return out
with sync_playwright() as p:
    b=p.chromium.launch(headless=True,channel='chromium',args=['--use-gl=angle','--use-angle=vulkan','--enable-features=Vulkan','--ignore-gpu-blocklist'])
    for sim in ('','&sim=1'):
        c=b.new_context(viewport={'width':1440,'height':810}); c.route('**/*',lambda r: r.abort() if r.request.method!='GET' else r.continue_()); c.add_init_script(HOOK); pg=c.new_page()
        pg.goto(URL+'/?prueba3d=1'+sim); pg.wait_for_selector('[data-room-ready="true"]',timeout=60000); pg.wait_for_timeout(5000)
        W=words(pg.evaluate("fetch('/api/state').then(r=>r.json())")['tasks'])
        def look(tag):
            T=pg.evaluate("[...__live.entries()].flatMap(([c,l])=>l.filter(t=>t.x<c.width&&t.r>0&&t.y>0&&t.y<c.height+40).map(t=>t.t))"); bad=sorted({t for t in T if any(g in re.sub(r'\s+',' ',t).lower() for g in W)}); print(sim or 'real',tag,len(T),'texts',len(bad),'private:',[x[:60] for x in bad][:12])
            D=pg.evaluate("document.body.innerText").lower(); D=re.sub(r'\s+',' ',D); dom=[g for g in W if g in D]; print('   on the page:',dom[:5])
            if tag=='PUBLIC' and (bad or dom): failed.append((sim or 'real',bad,dom))
            if tag=='normal' and not bad: failed.append((sim or 'real','nothing to hide was seen: the check proves nothing',[]))
        look('normal')
        pg.click('[data-testid=settings-toggle]'); pg.click('[data-testid=public-enter]'); pg.wait_for_timeout(9000); look('PUBLIC')
        c.close()
    b.close()
print('PASS' if not failed else f'FAIL {failed}')
sys.exit(bool(failed))
