import math,random,json,re
src=open('gen.py').read(); exec(src[:src.index("H={1:(")])
INK='#2b2622'
# ================= portretten uit losse onderdelen
SKIN=['#f7ecd8','#f3dcc0','#ead2b4','#d8b592','#c39a76','#a97c5c','#8a6047']
HAIR=['#3a302b','#5d4738','#8a5a3c','#a8694a','#c99a5a','#d8bf8f','#bdb2a2','#e4ddd0']
CLOTH=['#9c4a3f','#6b7a72','#7a6a58','#8a5a4a','#66705e','#8a6f86','#5f7387','#b0894f','#4e5b52','#a06a5c']
BACK=['#efe2c8','#e3e6d6','#e6dfe6','#f0dccf','#dde4e4','#e9e0b9']
def pf(d,f,w=1.8,ex=''): return f'<path d="{d}" fill="{f}" stroke="{INK}" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round" {ex}></path>'
def ln(d,w=1.8,c=INK): return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"></path>'
HEADS={'ovaal':'M31 42C31 24 69 24 69 42C69 58 60 68 50 68C40 68 31 58 31 42Z','rond':'M30 44C30 25 70 25 70 44C70 60 61 67 50 67C39 67 30 60 30 44Z','hoekig':'M31 41C31 25 69 25 69 41L68 56C66 64 58 69 50 69C42 69 34 64 32 56Z'}
def build(q):
    sk,ha,cl=q['skin'],q['hair'],q['cloth']; h=q['style']; o=''
    back={'bob':'M27 44C22 14 78 14 73 44C76 58 74 66 70 70L30 70C26 66 24 58 27 44Z','lang':'M27 46C22 16 78 16 73 46C74 62 80 76 76 88L24 88C20 76 26 62 27 46Z','krullen':'M50 12C58 8 68 13 70 20C80 24 82 36 77 42C84 50 80 62 72 63C68 70 32 70 28 63C20 62 16 50 23 42C18 36 20 24 30 20C32 13 42 8 50 12Z','staart':'M66 24C84 20 90 40 82 58C80 64 76 66 74 62C78 50 76 40 66 34Z','vlechten':'M28 46C26 60 24 74 28 86L36 86C38 74 36 60 36 50ZM72 46C74 60 76 74 72 86L64 86C62 74 64 60 64 50Z','hoofddoek':'M24 46C20 12 80 12 76 46C78 62 80 72 86 80L14 80C20 72 22 62 24 46Z'}
    if h in back: o+=pf(back[h],q['accent'] if h=='hoofddoek' else ha)
    if h=='knot': o+=f'<circle cx="50" cy="13" r="10" fill="{ha}" stroke="{INK}" stroke-width="1.8"></circle>'
    o+=pf('M8 104C9 84 24 78 40 75L60 75C76 78 91 84 92 104Z',cl)+pf('M42 60L42 76C45 83 55 83 58 76L58 60Z',sk)
    k=q['dress']
    if k in('stropdas','strik'): o+=pf('M41 74L50 90L59 74L66 77L57 104L43 104L34 77Z','#fcf6ea')
    if k=='stropdas': o+=pf('M47 87L53 87L55 104L45 104Z',q['accent'])
    if k=='strik': o+=pf('M50 87L40 81L40 93ZM50 87L60 81L60 93Z',q['accent'])
    if k=='v-hals': o+=pf('M40 75L50 88L60 75L64 78L52 94L48 94L36 78Z','#f3e4c8')
    if k=='col': o+=pf('M39 70C44 75 56 75 61 70L63 81C56 87 44 87 37 81Z',cl)
    if k=='parels': o+=''.join(f'<circle cx="{50+x}" cy="{81+y}" r="2.7" fill="#fffaf0" stroke="{INK}" stroke-width=".9"></circle>' for x,y in((-10,-4),(-7,0),(-2.5,2.5),(2.5,2.5),(7,0),(10,-4)))
    if k=='sjaal': o+=pf('M37 71C44 79 56 79 63 71L67 79C58 90 42 90 33 79Z',q['accent'])+pf('M55 85L64 82L68 100L58 102Z',q['accent'])
    if k=='schort': o+=pf('M36 104V88H64V104Z','#fcf6ea')+ln('M38 88L41 76M62 88L59 76')
    if h not in('hoofddoek','bob','lang'): o+=pf('M31 44C26 41 26 52 32 52Z',sk)+pf('M69 44C74 41 74 52 68 52Z',sk)
    o+=pf(HEADS[q['head']],sk)
    b=q['beard']
    if b=='baard': o+=pf('M31 47C30 78 70 78 69 47C65 56 59 55 50 55C41 55 35 56 31 47Z',ha)
    if b=='sikje': o+=pf('M42 60C42 74 58 74 58 60C54 63 46 63 42 60Z',ha)
    front={'bob':'M30 45C28 20 72 18 71 45C66 40 62 34 60 29C52 37 40 39 34 38C33 41 32 43 30 45Z','knot':'M30 43C27 18 73 18 70 43C66 35 58 30 50 30C42 30 34 35 30 43Z','lang':'M30 46C27 18 73 18 71 46C68 36 60 30 52 28C46 34 36 36 30 46Z','krullen':'M30 42C27 30 34 22 42 24C48 18 58 19 61 25C69 24 73 34 70 43C66 41 64 36 62 34C57 38 52 34 48 34C43 38 36 35 30 42Z','staart':'M30 43C26 17 74 17 70 43C67 33 60 29 54 29C44 29 35 33 30 43Z','vlechten':'M30 46C26 18 48 20 50 25C52 20 74 18 70 46C68 38 58 34 50 27C42 34 32 38 30 46Z','pixie':'M29 44C24 16 72 14 71 44C68 42 67 38 66 35C58 36 46 32 42 28C40 34 34 36 32 38Z','kort':'M30 42C26 16 74 16 70 42C68 36 66 33 63 32C55 34 42 34 37 32C34 33 32 36 30 42Z','scheiding':'M29 43C25 17 74 14 71 43C69 38 68 35 66 32C56 34 46 31 40 26C38 32 33 36 29 43Z','kuif':'M30 42C28 32 32 27 36 26C34 14 62 8 68 20C74 26 72 36 70 42C68 36 66 33 63 31C54 33 44 32 37 32C34 33 32 37 30 42Z','zijkant':'M30 42C28 26 38 22 42 24C36 28 34 34 33 42ZM70 42C72 26 62 22 58 24C64 28 66 34 67 42Z','hoofddoek':'M29 47C27 18 73 18 71 47C73 62 62 74 50 76C38 74 27 62 29 47ZM34 45C34 60 41 68 50 68C59 68 66 60 66 45C64 28 36 28 34 45Z'}
    if h in front: o+=pf(front[h],q['accent'] if h=='hoofddoek' else ha,ex='fill-rule="evenodd"')
    if h=='hoed': o+=pf('M30 42C30 36 32 32 34 30L66 30C68 32 70 36 70 42L67 38L33 38Z',ha)+pf('M20 31C32 25 68 25 80 31C70 36 30 36 20 31Z',q['hat'])+pf('M32 28C33 8 42 11 50 13C58 11 67 8 68 28C56 31 44 31 32 28Z',q['hat'])+pf('M32 28C44 31 56 31 68 28L67.5 23C56 26 44 26 32.500 23Z',q['accent'])
    if h=='pet': o+=pf('M31 42L32 32H68L69 42L66 37H34Z',ha)+pf('M27 32C24 12 74 10 73 31C60 27 42 27 27 32Z',q['hat'])+pf('M27 32C40 26 60 27 73 31C78 34 70 36 64 34C52 32 38 34 27 32Z',q['hat'])
    if q.get('ears') and h not in('hoofddoek',): o+=''.join(f'<circle cx="{x}" cy="56" r="2.8" fill="#d9ae4e" stroke="{INK}" stroke-width="1"></circle>' for x in(29.5,70.5))
    o+=ln({'vlak':'M37.500 40H46M54 40H62.500','boog':'M38 41Q42 37.500 46 40.500M54 40.500Q58 37.500 62 41','streng':'M38 38.500L46 41.500M54 41.500L62 38.500','zorg':'M38 41.500L46 38.500M54 38.500L62 41.500'}[q['brow']],2)
    o+=''.join(f'<ellipse cx="{x}" cy="46.500" rx="2.200" ry="2.600" fill="{INK}"></ellipse>' for x in(42,58))
    if q['wrinkle']: o+=ln('M36 50.500L38.500 52M64 50.500L61.500 52M42 57L40.500 60M58 57L59.500 60',1.2)
    o+=ln({'recht':'M50 47L48 54L51 54.500','rond':'M50 47V52Q46.500 55 50 56Q53 56 53 54','spits':'M51 46L46.500 54.500L51 55.500'}[q['nose']],1.7)
    if q['glass']=='rond': o+=f'<g fill="#ffffff66" stroke="{INK}" stroke-width="1.800"><circle cx="42" cy="46.500" r="6.500"></circle><circle cx="58" cy="46.500" r="6.500"></circle><path d="M48.500 46.500H51.500"></path></g>'
    if q['glass']=='hoekig': o+=f'<g fill="#ffffff66" stroke="{INK}" stroke-width="2"><rect x="35" y="41.500" width="13" height="10" rx="2"></rect><rect x="52" y="41.500" width="13" height="10" rx="2"></rect><path d="M48 45H52"></path></g>'
    if q['glass']=='monocle': o+=f'<g fill="#ffffff66" stroke="#a07a2e" stroke-width="2"><circle cx="58" cy="46.500" r="6.500"></circle><path d="M63 51C67 60 66 72 62 80" fill="none" stroke-width="1.200"></path></g>'
    if b=='snor': o+=pf('M50 57C46 54 40 56 37 61C43 62 47 61 50 59C53 61 57 62 63 61C60 56 54 54 50 57Z',ha)
    else: o+=ln({'glimlach':'M45 60Q50 64 55 60','vlak':'M45 61.500H55','scheef':'M45 61Q51 63 55.500 59','pruil':'M45.500 62.500Q50 59 54.500 62.500'}[q['mouth']],2.4,'#a33b3b' if q['lip'] else '#6d3a30')
    return o
def rnd(seed,g):
    r=random.Random(seed); f=g=='v'; old=r.random()<.25
    return dict(skin=r.choice(SKIN),hair=r.choice(HAIR[6:] if old else HAIR[:6]),cloth=r.choice(CLOTH),accent=r.choice(['#8f2c26','#2b2622','#b0894f','#5f7387','#66705e','#8a6f86']),hat=r.choice(['#5a4a3e','#6d6a5c','#3f4a50','#8a6d4a']),
    style=r.choice(['bob','knot','lang','krullen','staart','vlechten','pixie','hoofddoek'] if f else ['kort','scheiding','kuif','zijkant','krullen','hoed','pet','kaal']),
    head=r.choice(list(HEADS)),beard='geen' if f else r.choice(['geen','geen','snor','baard','sikje']),dress=r.choice(['v-hals','col','parels','sjaal'] if f else ['stropdas','strik','v-hals','col','sjaal']),
    brow=r.choice(['vlak','boog','streng','zorg']),nose=r.choice(['recht','rond','spits']),mouth=r.choice(['glimlach','glimlach','vlak','scheef','pruil']),glass=r.choice(['geen']*9+['rond','hoekig']*2+([] if f else ['monocle'])),ears=f and r.random()<.5,lip=f,wrinkle=old,back=r.choice(BACK))
def mk(**k): b=dict(accent='#8f2c26',hat='#5d4738',head='ovaal',beard='geen',brow='boog',nose='recht',mouth='glimlach',glass='geen',ears=False,lip=False,wrinkle=False,back='#efe2c8'); b.update(k); return b
CAST={'Eva':mk(skin=SKIN[0],hair='#d8bf8f',cloth='#9c4a3f',style='bob',dress='parels',lip=True),'Femke':mk(skin=SKIN[0],hair='#a8694a',cloth='#6b7a72',style='knot',dress='v-hals',lip=True,back='#e3e6d6'),
'Joost':mk(skin=SKIN[1],hair='#bdb2a2',cloth='#7a6a58',style='zijkant',dress='stropdas',beard='baard',glass='rond',wrinkle=True,back='#e9e0b9'),'Koen':mk(skin=SKIN[5],hair='#3a302b',cloth='#8a5a4a',style='kort',dress='strik',accent='#2b2622',head='hoekig',brow='vlak',back='#dde4e4'),
'Ruben':mk(skin=SKIN[2],hair='#5d4738',cloth='#66705e',style='hoed',dress='stropdas',beard='snor',back='#f0dccf'),'Tess':mk(skin=SKIN[3],hair='#40332f',cloth='#8a6f86',style='lang',dress='sjaal',accent='#d9ae4e',ears=True,lip=True,back='#e6dfe6')}
def pic(q,w,h,rad,ex=''): return f'<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" style="flex: none; display: block; width: {w}; height: {h}; background: {q["back"]}; border-radius: {rad}; {ex}">{build(q)}</svg>'
def portrait(n,t,w,h,rad,extra=''): return pic(CAST[n],w,h,rad,extra)

# ================= ruimtelijk bord
def mix(a,b,k):
    A=[int(a[i:i+2],16) for i in(1,3,5)];B_=[int(b[i:i+2],16) for i in(1,3,5)]
    return '#'+''.join(f'{round(x+(y-x)*k):02x}' for x,y in zip(A,B_))
class Cam:
    def __init__(s,yaw,pitch,dist): s.a=math.radians(yaw);s.p=math.radians(pitch);s.D=dist
    def d(s,x,y): x-=300;y-=300; return x*math.sin(s.a)+y*math.cos(s.a)
    def __call__(s,x,y,z=0):
        X=x-300;Y=y-300; u=X*math.cos(s.a)-Y*math.sin(s.a); d=X*math.sin(s.a)+Y*math.cos(s.a)
        f=s.D/(s.D-(d*math.cos(s.p)+z*math.sin(s.p)))
        return (u*f,(d*math.sin(s.p)-z*math.cos(s.p))*f,f)
def hull(p):
    p=sorted(set((round(a,1),round(b,1)) for a,b in p))
    def half(p):
        h=[]
        for q in p:
            while len(h)>1 and (h[-1][0]-h[-2][0])*(q[1]-h[-2][1])-(h[-1][1]-h[-2][1])*(q[0]-h[-2][0])<=0: h.pop()
            h.append(q)
        return h
    a=half(p);b=half(p[::-1]); return a[:-1]+b[:-1]
def board3(yaw,pitch,dist,mob,i):
    C=Cam(yaw,pitch,dist); pts=[]
    def pj(P): 
        r=[C(*p)[:2] for p in P]; pts.extend(r); return r
    def D(r): return 'M'+'L'.join(f'{a:.1f} {b:.1f}' for a,b in r)+'Z'
    def poly(P,f,ex=''): return f'<path d="{D(pj(P))}" fill="{f}" {ex}></path>'
    def quad(x,y,w,h,f,ex='',z=0): return poly([(x,y,z),(x+w,y,z),(x+w,y+h,z),(x,y+h,z)],f,ex)
    def circ(cx,cy,r,z,n=20): return [(cx+r*math.cos(2*math.pi*k/n),cy+r*math.sin(2*math.pi*k/n),z) for k in range(n)]
    def prism(base,z0,z1,top,side,k=1.0,out=1.6,smooth=False):
        # grondvlak (x, y) van z0 naar z1; k schaalt de bovenkant; licht van linksachter
        if sum(base[j][0]*base[(j+1)%len(base)][1]-base[(j+1)%len(base)][0]*base[j][1] for j in range(len(base)))<0: base=base[::-1]
        cx=sum(p[0] for p in base)/len(base);cy=sum(p[1] for p in base)/len(base)
        lo=[(x,y,z0) for x,y in base];hi=[(cx+(x-cx)*k,cy+(y-cy)*k,z1) for x,y in base]; o='';n=len(base);faces=[]
        for j in range(n):
            m=(j+1)%n; a,b=base[j],base[m]; nx,ny=b[1]-a[1],-(b[0]-a[0]); L=math.hypot(nx,ny) or 1; nx/=L;ny/=L
            r=pj([lo[j],lo[m],hi[m],hi[j]])
            if nx*math.sin(C.a)+ny*math.cos(C.a)<=.02: continue
            sh=.04+.30*max(0,nx*.85+ny*.2); f=mix(side,'#1a1210',sh)
            faces.append((C.d((a[0]+b[0])/2,(a[1]+b[1])/2),f'<path d="{D(r)}" fill="{f}" stroke="{f if smooth or not out else INK}" stroke-width="{.7 if smooth or not out else out*.7}" stroke-linejoin="round"></path>'))
        o+=''.join(f for _,f in sorted(faces)); o+=f'<path d="{D(pj(hi))}" fill="{top}" stroke="{top if not out else INK if not smooth else mix(top,"#1a1210",.45)}" stroke-width="{out*.7 or .8}" stroke-linejoin="round"></path>'
        if out:
            H_=hull([C(*p)[:2] for p in lo+hi]); o+=f'<path d="{D(H_)}" fill="none" stroke="{INK}" stroke-width="{out}" stroke-linejoin="round"></path>'
        return o
    def rect(x,y,w,h): return [(x,y),(x,y+h),(x+w,y+h),(x+w,y)][::-1]
    def cyl(cx,cy,r,z0,z1,top,side,k=1.0,out=1.6): return prism([(p[0],p[1]) for p in circ(cx,cy,r,0,22)],z0,z1,top,side,k,out,smooth=True)
    def ball(x,y,z,r,f):
        a,b,s=C(x,y,z); r*=s; pts.append((a,b-r)); return f'<circle cx="{a:.1f}" cy="{b:.1f}" r="{r:.1f}" fill="{f}" stroke="{INK}" stroke-width="1.2"></circle><circle cx="{a-r*.3:.1f}" cy="{b-r*.35:.1f}" r="{r*.28:.1f}" fill="#fff" opacity=".6"></circle>'
    def shadow(P,op=.2):
        n=len(pts); t=poly([(x,y,0) for x,y in P],'#1a1210',f'opacity="{op}"'); del pts[n:]; return t
    def fit(r0,c0,w,fn,hi=.95,lab=False,mx=1.25,low=.05):
        # past het voorwerp in zijn eigen vak (w vakken breed), met de onderkant op de onderste vaklijn
        keep=pts[:]; pts.clear(); g=fn(); x0,x1=min(p[0] for p in pts),max(p[0] for p in pts); y0,y1=min(p[1] for p in pts),max(p[1] for p in pts); pts[:]=keep
        yt=C(300,r0*100)[1]; yb=C(300,r0*100+100)[1]; H_=yb-yt
        if lab: hi=.74
        xl=C(c0*100,r0*100+80)[0]; xr=C((c0+w)*100,r0*100+80)[0]
        k=min(mx,(H_*(hi-low))/(y1-y0),(xr-xl)*.92/(x1-x0))
        return f'<g transform="translate({(xl+xr)/2-k*(x0+x1)/2:.1f} {yb-low*H_-k*y1:.1f}) scale({k:.3f})">{g}</g>'
    o=''
    # voetstuk
    M=36 if mob else 46; o+=f'<path d="{D([(a+16,b+30) for a,b in pj([(-M,-M,-30),(600+M,-M,-30),(600+M,600+M,-30),(-M,600+M,-30)])])}" fill="#2b2622" opacity=".2" style="filter: blur(14px)"></path>'
    o+=prism(rect(-M,-M,600+2*M,600+2*M),-30,0,'#cfa878','#a97d50',out=2.4)
    o+=quad(-M+7,-M+7,600+2*M-14,600+2*M-14,'none','stroke="#8a6340" stroke-width="1.4"')
    # vloeren
    pal={'B':('#ead7b4','#d3b98c'),'K':('#e0eadd','#bcd2c0'),'Z':('#e2dcec','#cabfdc'),'H':('#f3dcd0','#dfb7a6')}
    for n,c,r,w,h in RECT: o+=quad(c*100,r*100,w*100,h*100,pal[n][0])
    def lines(L,c,w): 
        d=''.join('M{:.1f} {:.1f}L{:.1f} {:.1f}'.format(*pj([(a,b,0)])[0],*pj([(e,f,0)])[0]) for a,b,e,f in L); return f'<path d="{d}" fill="none" stroke="{c}" stroke-width="{w}"></path>'
    o+=lines([(0,y,300,y) for y in range(25,200,25)]+[(x+(37 if (y//25)%2 else 0),y,x+(37 if (y//25)%2 else 0),y+25) for y in range(0,200,25) for x in(60,150,240)],pal['B'][1],1.5)
    d='';dz=''
    for a in range(12):
        for b in range(8):
            if (a+b)%2==0: d+=D(pj([(300+a*25,b*25,0),(325+a*25,b*25,0),(325+a*25,b*25+25,0),(300+a*25,b*25+25,0)]))
    o+=f'<path d="{d}" fill="{pal["K"][1]}"></path>'
    for a in range(8):
        for b in range(8): x,y=a*50,200+b*50; dz+=D(pj([(x+25,y+2,0),(x+48,y+25,0),(x+25,y+48,0),(x+2,y+25,0)]))
    o+=f'<path d="{dz}" fill="{pal["Z"][1]}" opacity=".7"></path>'
    o+=quad(414,214,172,372,'none',f'stroke="{pal["H"][1]}" stroke-width="4"')
    dh=''
    for a in range(4):
        for b in range(8): x,y=425+a*50,225+b*50; dh+=D(pj([(x,y-13,0),(x+13,y,0),(x,y+13,0),(x-13,y,0)]))
    o+=f'<path d="{dh}" fill="none" stroke="{pal["H"][1]}" stroke-width="2.4"></path>'
    # arcering, dimmen, cellijnen
    ha=''
    for r,c in BLOCK:
        for k in range(8,200,16):
            a=[(c*100+min(k,100),r*100+max(0,k-100)),(c*100+max(0,k-100),r*100+min(k,100))]; ha+='M{:.1f} {:.1f}L{:.1f} {:.1f}'.format(*pj([(*a[0],0)])[0],*pj([(*a[1],0)])[0])
    o+=f'<path d="{ha}" stroke="{INK}" stroke-width="3" opacity=".3"></path>'
    for r,c in DIM: o+=quad(c*100,r*100,100,100,'#2b2622','opacity=".2"')
    o+=lines([(k*100,0,k*100,600) for k in range(1,6)]+[(0,k*100,600,k*100) for k in range(1,6)],'#6b5a48',1.3).replace('<path','<path opacity=".6"',1)
    # keuze: gekozen persoon kan hier heen; alleen een kruis voor doorstreping
    for r,c in CROSS:
        x,y=c*100,r*100; o+=lines([(x+28,y+28,x+72,y+72),(x+72,y+28,x+28,y+72)],'#8f2c26',7).replace('stroke-width="7"','stroke-width="7" stroke-linecap="round"')
    # cijfers op de rand
    fs=25 if mob else 21
    for k in range(6):
        for X,Y in((k*100+50,-M*.52),(-M*.54,k*100+50)):
            a,b,s=C(X,Y,0); o+=f'<text x="{a:.1f}" y="{b+fs*.36:.1f}" text-anchor="middle" font-size="{fs}" font-weight="700" fill="#2b2622">{k+1}</text>'
    # muren: per cel één blokje; achter hoog, voor laag
    items=[];T_=9
    HI=74;LO=26;FR=12
    top='#2b2622';side='#e3cda6'
    for P in ((0,0,600,0),(0,600,600,600),(0,0,0,600),(600,0,600,600),(0,200,600,200),(300,0,300,200),(400,200,400,600)):
        x0,y0,x1,y1=P; h=5; o+=quad(x0-h,y0-h,x1-x0+2*h,y1-y0+2*h,INK)
    # meubels
    def put(x,y,fn,rc=None,w=1,**k): items.append((C.d(x,y),(lambda:fit(rc[0],rc[1],w,fn,**k))))
    def stoolf(x,y):
        def f():
            r=shadow([(p[0]+12,p[1]+9) for p in circ(x,y,25,0)])
            for a,b in((-15,-15),(15,-15),(-15,15),(15,15)): r+=prism(rect(x+a-3,y+b-3,6,6),0,30,'#5a3f2b','#6b4a32',out=1)
            return r+cyl(x,y,25,30,36,'#8a6444','#8a6444')+cyl(x,y,22,36,42,'#b04a3c','#8f3a2f',.9)
        put(x,y,f,(int(y//100),int(x//100)),hi=.86 if y<100 else .5,mx=1.1)
    stoolf(150,50);stoolf(150,150)
    def tablef():
        r=shadow(rect(322,124,172,72))
        for a,b in((316,118),(476,118),(316,172),(476,172)): r+=prism(rect(a,b,9,9),0,34,'#5a3f2b','#7a5638',out=1)
        r+=prism(rect(310,112,180,76),34,41,'#b98a5e','#8f6540')
        r+=''.join(poly([(314,y,41),(486,y,41)],'none','stroke="#9c7048" stroke-width="1.2"') for y in(131,150,169))
        for cx in(350,450): r+=poly(circ(cx,150,21,42),'#fffaf0',f'stroke="{INK}" stroke-width="1.2"')+poly(circ(cx,150,13,42),'none','stroke="#c9b9a0" stroke-width="1.4"')
        r+=cyl(400,150,14,41,47,'#e8dcc4','#d3c3a4',1.35,1.2)
        return r+ball(394,150,54,8,'#b8443a')+ball(406,146,54,8,'#d09a3c')+ball(402,156,55,7.5,'#7f9a55')
    put(400,150,tablef,(1,3),2)
    def plantf():
        x,y=450,250; r=shadow([(p[0]+14,p[1]+10) for p in circ(x,y,30,0)])+cyl(x,y,17,0,28,'#4a3426','#b5674a',1.3)+cyl(x,y,23,28,33,'#5a4030','#c47a5a')
        a,b,s=C(x,y,33); pts.extend([(a,b-69*s),(a-46*s,b-20*s),(a+46*s,b-20*s)])
        for g,(ang,L,w) in enumerate(((-72,46,11),(72,46,11),(-48,56,12),(48,56,12),(-24,64,12),(24,64,12),(0,68,12),(-60,34,10),(60,34,10),(-12,44,11),(14,42,11))):
            c=['#6f8f68','#87a67a','#5c7d58'][g%3]; r+=f'<g transform="translate({a:.1f} {b:.1f}) rotate({ang}) scale({s:.3f})"><path d="M0 0C{-w} {-L*.35} {-w} {-L*.75} 0 {-L}C{w} {-L*.75} {w} {-L*.35} 0 0Z" fill="{c}" stroke="{INK}" stroke-width="1.3"></path><path d="M0 -4V{-L*.8}" stroke="#3f5a3d" stroke-width="1.100"></path></g>'
        return r
    put(450,250,plantf,(2,4),lab=True)
    def statuef():
        x,y=250,350; r=shadow(rect(x-20,y-14,64,54))+prism(rect(x-27,y-27,54,54),0,9,'#d9d0c0','#cfc4b0')+prism(rect(x-20,y-20,40,40),9,38,'#ece4d5','#ddd3c1')+prism(rect(x-24,y-24,48,48),38,44,'#f3ecdf','#d9d0c0')
        a,b,s=C(x,y+4,44); pts.append((a,b-66*s)); b1=re.sub(r'^.*?(<path d="M26 64)',r'\1',statue(0,0,1),flags=re.S)[:-4]
        return r+f'<g transform="translate({a-50*s*1.05:.1f} {b-64*s*1.05:.1f}) scale({s*1.05:.3f})"><path d="M26 64C26 50 38 48 43 45L42 41C36 35 36 28 36 24C34 8 52 5 60 11C64 16 63 22 63 26C63 34 60 39 57 41L57 45C62 48 74 50 74 64Z" fill="{INK}" stroke="{INK}" stroke-width="4" stroke-linejoin="round"></path>{b1}</g>'
    put(250,350,statuef,(3,2))
    def pianof():
        X,Y=100,500; S=[(12,84),(12,34),(15,20),(25,12),(37,13),(46,22),(54,34),(68,40),(82,45),(89,56),(89,84)]
        base=[(X+a,Y+b) for a,b in S]
        area=sum(base[j][0]*base[(j+1)%len(base)][1]-base[(j+1)%len(base)][0]*base[j][1] for j in range(len(base)))
        ref=rect(0,0,1,1); ra=sum(ref[j][0]*ref[(j+1)%4][1]-ref[(j+1)%4][0]*ref[j][1] for j in range(4))
        if area*ra<0: base=base[::-1]
        r=shadow([(a+12,b+8) for a,b in base])
        for a,b in((20,26),(18,76),(82,76)): r+=prism(rect(X+a-3,Y+b-3,6,6),0,26,'#2f2723','#3a302b',out=1)
        r+=prism(base,26,44,'#4a3f38','#3a302b')
        inn=[(X+50+(a-50)*.82,Y+49+(b-49)*.74,44.5) for a,b in S]; r+=poly(inn,'#b98a4e',f'stroke="{INK}" stroke-width="1.2"')
        r+=''.join(poly([(X+t,Y+a,45),(X+t,Y+70,45)],'none','stroke="#f0dcae" stroke-width="1"') for t,a in((24,26),(31,24),(38,28),(45,36),(52,42),(59,46),(66,48),(73,52)))
        r+=quad(X+14,Y+73,73,15,'#fffaf0',f'stroke="{INK}" stroke-width="1.2"',45)
        r+=''.join(poly([(X+14+7.3*k,Y+73,45),(X+14+7.3*k,Y+88,45)],'none','stroke="#8d8378" stroke-width=".9"') for k in range(1,10))+''.join(quad(X+14+7.3*k-2,Y+73,4,8.5,INK,'',45.3) for k in(1,2,4,5,6,8,9))
        lid=[(X+12+(a-12)*.55,Y+b,45+(a-12)*.62) for a,b in S if b<72]+[(X+12+77*.55,Y+68,45+77*.62),(X+12,Y+68,45)]
        r+=poly(lid,'#5d5048',f'stroke="{INK}" stroke-width="1.8" stroke-linejoin="round" opacity=".96"')
        return r+poly([(X+70,Y+58,44),(X+50,Y+58,90)],'none',f'stroke="{INK}" stroke-width="2"')
    put(150,550,pianof,(5,1))
    # pionnen: een staand portret op een voetje
    def pawn(n,l,x,y,z):
        def f():
            r='' if z else shadow([(p[0]+12,p[1]+9) for p in circ(x,y,26,0)])
            r+=cyl(x,y,23,z,z+7,'#5a4a3e','#3f342c')
            a,b,s=C(x,y,z+37); R=32*s; q=CAST[n]; cid=f'{i}{n}'
            r+=f'<circle cx="{a+4.5*s:.1f}" cy="{b+1:.1f}" r="{R+4:.1f}" fill="#1d1815"></circle><circle cx="{a:.1f}" cy="{b:.1f}" r="{R+4:.1f}" fill="#fcf8ef" stroke="{INK}" stroke-width="2"></circle><clipPath id="{cid}"><circle cx="{a:.1f}" cy="{b:.1f}" r="{R:.1f}"></circle></clipPath><g clip-path="url(#{cid})"><rect x="{a-R:.1f}" y="{b-R:.1f}" width="{2*R:.1f}" height="{2*R:.1f}" fill="{q["back"]}"></rect><g transform="translate({a-R:.1f} {b-R:.1f}) scale({2*R/100:.3f})">{build(q)}</g></g><circle cx="{a:.1f}" cy="{b:.1f}" r="{R:.1f}" fill="none" stroke="{INK}" stroke-width="1.4"></circle><circle cx="{a+R*.78:.1f}" cy="{b+R*.78:.1f}" r="{14*s:.1f}" fill="{INK}" stroke="#fcf8ef" stroke-width="2"></circle><text x="{a+R*.78:.1f}" y="{b+R*.78+6*s:.1f}" text-anchor="middle" font-size="{17*s:.1f}" font-weight="700" fill="#fcf8ef">{l}</text>'
            pts.extend([(a,b-R-5),(a-R-5,b),(a+R+8,b)]); return r
        items.append((C.d(x,y)+3,lambda:fit(int(y//100),int(x//100),1,f,hi=.93 if not z else .985,low=.05 if not z else .17,mx=1.3)))
    pawn('Femke','F',150,150,1);pawn('Ruben','R',450,450,0)
    for _,f in sorted(items,key=lambda t:t[0]): o+=f()
    # naambordjes aan de achtermuur van elke kamer
    ns=23 if mob else 17
    for n,(nm,r,c) in NAMES.items():
        w={'Bar':1.75,'Keuken':3.75,'Balzaal':3.8,'Hal':1.65}[nm]*ns+16; a,b,s=C(c*100+5,r*100+5)
        o+=f'<g><rect x="{a+2:.1f}" y="{b:.1f}" width="0" height="0" fill="none"></rect><path d="M{a:.1f} {b:.1f}H{a+w-6:.1f}V{b+ns*1.1:.1f}Q{a+w-6:.1f} {b+ns*1.3:.1f} {a+w-10:.1f} {b+ns*1.3:.1f}H{a:.1f}Z" fill="#fcf8ef" opacity=".92"></path><text x="{a+5:.1f}" y="{b+ns*1.0:.1f}" font-size="{ns}" font-weight="700" fill="{INK}">{nm}</text></g>'
    x0=min(p[0] for p in pts)-4;x1=max(p[0] for p in pts)+(6 if mob else 14);y0=min(p[1] for p in pts)-6;y1=max(p[1] for p in pts)+(24 if mob else 34)
    return f'<svg role="img" aria-label="Ruimtelijke plattegrond van zes bij zes, schuin van voren gezien, met Bar, Keuken, Balzaal en Hal. Femke staat op rij 2, kolom 2 en Ruben op rij 5, kolom 5." viewBox="{x0:.0f} {y0:.0f} {x1-x0:.0f} {y1-y0:.0f}" style="display: block; width: 100%; height: auto; font-family: inherit; overflow: visible">{o}</svg>'

VIEW=None
def board(t,i,mob): return board3(*VIEW,mob,i)
_page=page
def page1(view,mob,tag):
    global VIEW; VIEW=view; _,b=_page(1,mob)
    # het bord ligt los op de pagina, zonder vel papier eromheen
    b=re.sub(r'<div style="padding: (4|14)px; background: #fcf8ef; border: 1px solid #d8cdb8; box-shadow: [^"]*">',f'<div style="margin: 0 {"-8px" if mob else "-14px 0 -10px"}">',b,count=1).replace('minmax(0, 560px)','minmax(0, 564px)')
    return b.replace('m1t',tag).replace('m1d',tag)
MEN='Ben Bas Daan Sem Lucas Milan Thijs Ruben Jeroen Tim Lars Bram Koen Joost Pieter Wouter Henk Kees Frank Victor'.split()
WOM='Anna Eva Emma Julia Sophie Lotte Sanne Fleur Iris Noor Lisa Femke Marieke Ingrid Petra Esther Karin Maud Tess Roos'.split()
def sheet():
    d="'Fraunces', Georgia, serif"
    def tile(n,q,sub='',s=96): return f'<figure style="margin: 0; display: flex; flex-direction: column; gap: 6px; align-items: center">{pic(q,f"{s}px",f"{round(s*1.18)}px","4px","border: 1px solid #b9a98a; box-shadow: 0 8px 14px -10px rgba(43,38,34,.7)")}<figcaption style="font: 600 16px/1.2 {d}; text-align: center">{n}{f"<div style=&quot;font: 400 13px/1.3 Inter, sans-serif; color: #5c534b&quot;>{sub}</div>".replace("&quot;",chr(34)) if sub else ""}</figcaption></figure>'
    h=lambda a,b:f'<div style="display: flex; flex-direction: column; gap: 4px"><h2 style="margin: 0; font: 600 28px/1.15 {d}">{a}</h2><p style="margin: 0; font-size: 16px; line-height: 24px; max-width: 760px; color: #5c534b">{b}</p></div>'
    days=''.join(tile('Ruben',rnd(s,'m'),dd) for s,dd in((101,'28 december'),(119,'29 december'),(107,'30 december'),(131,'31 december'),(113,'1 januari')))
    days2=''.join(tile('Tess',rnd(s,'v'),dd) for s,dd in((201,'28 december'),(203,'29 december'),(208,'30 december'),(211,'31 december'),(214,'1 januari')))
    row=lambda c:f'<div style="display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 22px 12px">{c}</div>'
    everyone=''.join(tile(n,rnd(n+'!4','m')) for n in MEN)+''.join(tile(n,rnd(n+'!4','v')) for n in WOM)
    return f'<div style="width: 1280px; box-sizing: border-box; padding: 40px 50px 48px; background: #f1e8d6; color: {INK}; font-family: Inter, system-ui, sans-serif; display: flex; flex-direction: column; gap: 26px"><h1 style="margin: 0; font: 600 44px/1.1 {d}">Portretten uit losse onderdelen</h1>{h("Elke dag een ander gezicht","Dezelfde naam krijgt per puzzel een nieuw portret. Binnen één puzzel blijft het gelijk, ook na herladen.")}{row(days+days2)}{h("Alle veertig namen","Haar, hoofdvorm, huid, bril, baard, hoed en kleding worden per persoon gecombineerd.")}{row(everyone)}</div>'
OUT=[('R3-bord','Ronde 3: platte muren, meubels in hun eigen vak',1280,page1((0,57,2600),False,'a')),('R3-telefoon','Ronde 3 (telefoon)',390,page1((0,67,4600),True,'b'))]
try: HH=json.load(open('r3/heights.json'))
except OSError: HH={}
for f,ti,w,body in OUT:
    open(f'r3/project/{f}.dc.html','w').write(f'''<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<title>{ti}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family={FONT[1].replace('&','&amp;')}&amp;display=swap">
<style>
body{{margin:0}}
</style>
</helmet>
{body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{HH.get(f,1000)}}}}}'>
class Component extends DCLogic {{
renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
''')
