import json, math, random, datetime
G=["BBBKKK","BBBKKK","ZZZZHH","ZZZZHH","ZZZZHH","ZZZZHH"]
NAMES={'B':('Bar',0,0),'K':('Keuken',0,3),'Z':('Balzaal',2,0),'H':('Hal',2,4)}
P=[('Eva','E','Slachtoffer','vrouw',None,[('Was alleen met de moordenaar.',0)]),
('Femke','F','Verdachte','vrouw',(1,1),[('Zat op een kruk.',1)]),
('Joost','J','Verdachte','man',None,[('Stond naast een piano.',0)]),
('Koen','K','Verdachte','man',None,[('Was niet samen met een vrouw.',0)]),
('Ruben','R','Verdachte','man',(4,4),[('Was alleen met Tess.',0),('Stond in de vijfde rij.',1)]),
('Tess','T','Verdachte','vrouw',None,[('Stond in een hoek van de kamer.',0)])]
SEL='Tess'; CROSS=[(0,2),(0,5),(5,5)]
BLOCK=[(1,3),(1,4),(2,4),(3,2),(5,1)]
DIM=[(r,c) for r in range(6) for c in range(6) if (r in(1,4) or c in(1,4)) and (r,c) not in((1,1),(4,4))]

# ---------- portretten: huid, haar, kleding, achtergrond
F={'Eva':('#f3cdb0','#e2b65c','#2f8f83','#f0b9a8'),'Femke':('#f6d3bb','#c8502a','#3b4f8f','#bcd9cf'),
'Joost':('#eec3a4','#b9b4ad','#5b4636','#e9cf93'),'Koen':('#9a6242','#241a18','#a93434','#a9c6dd'),
'Ruben':('#dba67f','#4b2e20','#33503f','#e6b9a0'),'Tess':('#b87a52','#2c1c22','#7b3f78','#d8d29a')}
def face(n,mode='flat'):
    sk,ha,cl,_=F[n]; line='#2b2622'
    if mode=='ink': sk,ha,cl={'Eva':('#f7ecd8','#d8bf8f','#9c4a3f'),'Femke':('#f7ecd8','#a8694a','#6b7a72'),'Joost':('#f1e2ca','#bdb2a2','#7a6a58'),'Koen':('#c9a98a','#3a302b','#8a5a4a'),'Ruben':('#ead2b4','#5d4738','#66705e'),'Tess':('#d8b592','#40332f','#8a6f86')}[n]
    st=f'stroke="{line}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"' if mode!='noir' else 'stroke="none"'
    ln=line if mode!='noir' else '#1b1220'
    def p(d,f,s=st): return f'<path d="{d}" fill="{f}" {s}></path>'
    o=''
    # haar achter
    if n=='Tess': o+=p('M27 46C22 16 78 16 73 46C74 62 80 76 76 88L24 88C20 76 26 62 27 46Z',ha)
    if n=='Eva': o+=p('M27 44C22 14 78 14 73 44C76 58 74 66 70 70L30 70C26 66 24 58 27 44Z',ha)
    if n=='Femke': o+=f'<circle cx="50" cy="13" r="11" fill="{ha}" {st}></circle>'
    # schouders en hals
    o+=p('M8 104C9 84 24 78 40 75L60 75C76 78 91 84 92 104Z',cl)
    o+=p('M42 60L42 76C45 83 55 83 58 76L58 60Z',sk)
    # kleding
    if n in('Joost','Ruben'): o+=p('M41 74L50 90L59 74L66 77L57 104L43 104L34 77Z','#f6f0e4')+p('M47 88L53 88L55 104L45 104Z','#8f2c2c' if n=='Joost' else '#2b2622')
    if n=='Koen': o+=p('M41 74L50 86L59 74L65 77L56 104L44 104L35 77Z','#f6f0e4')+p('M50 86L40 80L40 92ZM50 86L60 80L60 92Z','#231b1b')
    if n=='Eva': o+=''.join(f'<circle cx="{50+x}" cy="{80+y}" r="2.6" fill="#fffaf0" stroke="{ln}" stroke-width=".7"></circle>' for x,y in((-9,-3),(-6,1),(-2,3),(2,3),(6,1),(9,-3)))
    if n=='Femke': o+=p('M40 75L50 86L60 75L64 78L52 92L48 92L36 78Z','#f3e4c8')
    if n=='Tess': o+=p('M41 76C44 90 56 90 59 76L63 78C60 97 40 97 37 78Z','#e8c25a')
    # hoofd
    o+=p('M31 42C31 24 69 24 69 42C69 58 60 68 50 68C40 68 31 58 31 42Z',sk)
    o+=p('M31 44C26 41 26 52 32 52Z',sk)+p('M69 44C74 41 74 52 68 52Z',sk)
    # haar voor
    if n=='Eva': o+=p('M30 45C28 20 72 18 71 45C66 40 62 34 60 29C52 37 40 39 34 38C33 41 32 43 30 45Z',ha)
    if n=='Femke': o+=p('M30 43C27 18 73 18 70 43C66 35 58 30 50 30C42 30 34 35 30 43Z',ha)
    if n=='Joost': o+=p('M30 42C28 26 38 22 42 24C36 28 34 34 33 42ZM70 42C72 26 62 22 58 24C64 28 66 34 67 42Z',ha)+p('M32 50C32 76 68 76 68 50C64 57 59 55 50 55C41 55 36 57 32 50Z',ha)
    if n=='Koen': o+=p('M30 42C26 16 74 16 70 42C68 36 66 33 63 32C55 34 42 34 37 32C34 33 32 36 30 42Z',ha)
    if n=='Ruben': o+=p('M30 42C30 36 32 32 34 30L66 30C68 32 70 36 70 42L67 38L33 38Z',ha)+p('M20 31C32 25 68 25 80 31C70 36 30 36 20 31Z','#5a4334')+p('M32 28C33 8 42 11 50 13C58 11 67 8 68 28C56 31 44 31 32 28Z','#5a4334')+p('M32 28C44 31 56 31 68 28L67.5 23C56 26 44 26 32.500 23Z','#a93434')
    if n=='Tess': o+=p('M30 46C27 18 73 18 71 46C68 36 60 30 52 28C46 34 36 36 30 46Z',ha)+f'<circle cx="29" cy="56" r="3" fill="#e8c25a"></circle><circle cx="71" cy="56" r="3" fill="#e8c25a"></circle>'
    # gezicht
    lip='#a33b3b' if n in('Eva','Femke','Tess') else '#7a3b30'
    o+=f'<g fill="none" stroke="{ln}" stroke-width="1.8" stroke-linecap="round"><path d="M38 41Q42 38 46 41M54 41Q58 38 62 41"></path><path d="M50 46L48 54L51 54.500"></path></g>'
    o+=f'<ellipse cx="42" cy="46" rx="2.300" ry="2.700" fill="{ln}"></ellipse><ellipse cx="58" cy="46" rx="2.300" ry="2.700" fill="{ln}"></ellipse>'
    if n=='Joost': o+=f'<g fill="#ffffff55" stroke="{ln}" stroke-width="1.800"><circle cx="42" cy="46" r="6.500"></circle><circle cx="58" cy="46" r="6.500"></circle><path d="M48.500 46H51.500" ></path></g>'
    if n=='Ruben': o+=p('M50 57C46 54 40 56 37 61C43 62 47 61 50 59C53 61 57 62 63 61C60 56 54 54 50 57Z',ha)
    else: o+=f'<path d="M45 60Q50 {64 if n!="Koen" else 62} 55 60" fill="none" stroke="{lip}" stroke-width="2.600" stroke-linecap="round"></path>'
    if mode=='noir': o+=f'<path d="M53 {31 if n in("Ruben","Joost") else 25}C64 {32 if n in("Ruben","Joost") else 26} 69 32 69 42C69 58 60 68 50 68C58 56 57 40 53 {31 if n in("Ruben","Joost") else 25}ZM58 66L60 75C76 78 91 84 92 104H60C62 92 58 84 52 81C56 78 58 74 58 66Z" fill="#1d1030" opacity=".36"></path>'
    return o

# ---------- meubels, één cel = 100 eenheden
def stool(x,y,t):
    a,b,c={1:('#8a6444','#b98a5e','#5a3f2b'),2:('#b3312a','#de5a48','#6e1b18'),3:('#9c2f3c','#d2606a','#4a1420')}[t]
    return f'<g transform="translate({x} {y})"><ellipse cx="55" cy="62" rx="30" ry="27" fill="#1a1010" opacity=".25"></ellipse><g stroke="{c}" stroke-width="7" stroke-linecap="round"><path d="M28 28L72 72M72 28L28 72"></path></g><circle cx="50" cy="50" r="27" fill="{c}"></circle><circle cx="50" cy="49" r="24" fill="{a}"></circle><circle cx="46" cy="44" r="15" fill="{b}"></circle><circle cx="50" cy="49" r="2.500" fill="{c}"></circle></g>'
def table(x,y,t):
    w,l,d={1:('#a57f58','#c3a077','#5a3f2b'),2:('#a8642e','#cf8b4a','#5b3214'),3:('#7d4a30','#a86c45','#331a12')}[t]
    o=f'<g transform="translate({x} {y})"><rect x="18" y="26" width="172" height="62" rx="10" fill="#1a1010" opacity=".28"></rect><rect x="12" y="16" width="176" height="64" rx="10" fill="{d}"></rect><rect x="12" y="14" width="176" height="60" rx="10" fill="{w}"></rect><path d="M22 28H178M22 44H178M22 60H178" stroke="{l}" stroke-width="2" opacity=".6"></path>'
    for cx in(46,154): o+=f'<circle cx="{cx}" cy="44" r="18" fill="#fffaf0"></circle><circle cx="{cx}" cy="44" r="11.500" fill="none" stroke="#c9b9a0" stroke-width="1.500"></circle><path d="M{cx-25} 34V54M{cx+25} 34V54" stroke="#e9e2d5" stroke-width="3" stroke-linecap="round"></path>'
    o+=f'<ellipse cx="100" cy="44" rx="20" ry="16" fill="#e8dcc4"></ellipse><circle cx="93" cy="42" r="7.500" fill="#c33b2e"></circle><circle cx="105" cy="39" r="7" fill="#d99a35"></circle><circle cx="103" cy="50" r="6.500" fill="#6f9440"></circle></g>'
    return o
def plant(x,y,t):
    a,b,c={1:('#5f7d5a','#87a07b','#a56a4a'),2:('#1f7a4a','#48a868','#c8562f'),3:('#1e6650','#3f9a72','#8a4030')}[t]
    o=f'<g transform="translate({x} {y})"><ellipse cx="57" cy="62" rx="36" ry="32" fill="#1a1010" opacity=".25"></ellipse><circle cx="50" cy="52" r="20" fill="{c}"></circle>'
    for i in range(8):
        o+=f'<g transform="rotate({i*45+(8 if i%2 else 0)} 50 52)"><path d="M50 52C36 38 40 18 50 {8 if i%2==0 else 14}C60 18 64 38 50 52Z" fill="{a if i%2 else b}"></path><path d="M50 50V20" stroke="{b if i%2 else a}" stroke-width="2"></path></g>'
    return o+'</g>'
def statue(x,y,t):
    a,b,d={1:('#d9d0c0','#f3ecdf','#8d8373'),2:('#d5dcdb','#ffffff','#7e8f90'),3:('#a9a3c4','#e6dff2','#544d74')}[t]
    return f'<g transform="translate({x} {y})"><ellipse cx="60" cy="86" rx="36" ry="9" fill="#1a1010" opacity=".3"></ellipse><rect x="24" y="76" width="52" height="13" rx="2" fill="{d}"></rect><rect x="30" y="64" width="40" height="13" fill="{a}"></rect><path d="M26 64C26 50 38 48 43 45L43 38L57 38L57 45C62 48 74 50 74 64Z" fill="{b}"></path><path d="M57 38L57 45C62 48 74 50 74 64L56 64C58 54 54 46 52 38Z" fill="{d}" opacity=".55"></path><path d="M37 26C37 8 63 8 63 26C63 37 57 43 50 43C43 43 37 37 37 26Z" fill="{b}"></path><path d="M50 13C62 13 63 20 63 26C63 37 57 43 50 43C56 34 55 22 50 13Z" fill="{d}" opacity=".5"></path><path d="M36 24C34 8 52 6 60 11C54 15 44 16 36 24Z" fill="{a}"></path><path d="M44 27H48M53 27H57M50 28V34M46 38H54" stroke="{d}" stroke-width="1.800" stroke-linecap="round"></path></g>'
def piano(x,y,t):
    a,b={1:('#3a302b','#5d5048'),2:('#221c20','#4a3f49'),3:('#140d18','#43334f')}[t]
    o=f'<g transform="translate({x} {y})"><path d="M14 94V40C14 14 40 10 52 26C62 40 92 38 92 60V94Z" fill="#1a1010" opacity=".3"></path><path d="M10 88V36C10 8 38 4 50 20C60 34 90 34 90 56V88Z" fill="{a}"></path><path d="M18 60V37C18 16 36 14 45 27C54 40 82 40 82 58V60Z" fill="{b}"></path><path d="M26 58V32M34 58V25M42 58V28M50 58V36M58 58V40M66 58V43M74 58V48" stroke="#d8b25c" stroke-width="1.300" opacity=".85"></path><rect x="14" y="68" width="72" height="15" fill="#fffaf0"></rect>'
    o+=''.join(f'<path d="M{14+7.2*i:.1f} 68V83" stroke="#9b9187" stroke-width="1"></path>' for i in range(1,10))
    o+=''.join(f'<rect x="{14+7.2*i-2:.1f}" y="68" width="4" height="9" fill="#1b1518"></rect>' for i in(1,2,4,5,6,8,9))
    return o+'</g>'

# ---------- vloeren
def floors(i,t):
    if t==1: B,K,Z,H=('#ead7b4','#dcc49a'),('#dbe7da','#c6d8c8'),('#dfdaea','#cdc5de'),('#f1dacf','#e4c3b4')
    if t==2: B,K,Z,H=('#d99a5b','#c07f42'),('#f4f1e6','#8fc4b8'),('#f2c84b','#e3b02f'),('#e07a5f','#c9604a')
    if t==3: B,K,Z,H=('#8c5a3c','#6f432c'),('#c9d2d6','#7f99a6'),('#c99a56','#a97a3c'),('#8b3a4a','#6f2a3b')
    return f'''<defs>
<pattern id="{i}B" width="100" height="50" patternUnits="userSpaceOnUse"><rect width="100" height="50" fill="{B[0]}"></rect><path d="M0 .5H100M0 25H100M30 0V25M80 25V50" stroke="{B[1]}" stroke-width="2.500"></path><path d="M44 9H70M8 14H22M10 36H50M60 42H74" stroke="{B[1]}" stroke-width="1" opacity=".7"></path></pattern>
<pattern id="{i}K" width="50" height="50" patternUnits="userSpaceOnUse"><rect width="50" height="50" fill="{K[0]}"></rect><path d="M0 0H25V25H0ZM25 25H50V50H25Z" fill="{K[1]}"></path></pattern>
<pattern id="{i}Z" width="50" height="50" patternUnits="userSpaceOnUse"><rect width="50" height="50" fill="{Z[0]}"></rect><path d="M0 25L25 0L50 25L25 50Z" fill="{Z[1]}" opacity=".55"></path><path d="M12.500 12.500L37.500 37.500M25 0L50 25M0 25L25 50" stroke="{Z[1]}" stroke-width="1.600"></path></pattern>
<pattern id="{i}H" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="{H[0]}"></rect><path d="M20 7L33 20L20 33L7 20Z" fill="none" stroke="{H[1]}" stroke-width="2.500"></path><circle cx="20" cy="20" r="3" fill="{H[1]}"></circle><circle cx="0" cy="0" r="4" fill="{H[1]}"></circle><circle cx="40" cy="0" r="4" fill="{H[1]}"></circle><circle cx="0" cy="40" r="4" fill="{H[1]}"></circle><circle cx="40" cy="40" r="4" fill="{H[1]}"></circle></pattern>
<pattern id="{i}X" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="{4 if t<3 else 3.5}" height="12" fill="{'#2b2622' if t==1 else '#1a1020'}" opacity="{.2 if t==1 else .34}"></rect></pattern>
<radialGradient id="{i}L"><stop offset="0" stop-color="#ffdf9e" stop-opacity=".75"></stop><stop offset=".55" stop-color="#ffc46b" stop-opacity=".22"></stop><stop offset="1" stop-color="#ffc46b" stop-opacity="0"></stop></radialGradient>
<linearGradient id="{i}W" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b5188"></stop><stop offset="1" stop-color="#38264d"></stop></linearGradient>
</defs>'''
RECT=[('B',0,0,3,2),('K',3,0,3,2),('Z',0,2,4,4),('H',4,2,2,4)]
def token(n,l,cx,cy,t,i,r=36):
    ring={1:'#2b2622',2:'#fffaf0',3:'#f4e3c3'}[t]; bg=F[n][3] if t!=1 else '#f3e8d2'
    mode={1:'ink',2:'flat',3:'noir'}[t]; k=r*2/100
    lab={1:('#2b2622','#fbf7ee'),2:('#c8321f','#fff'),3:('#f4e3c3','#2a1838')}[t]
    return f'<g><circle cx="{cx+4}" cy="{cy+8}" r="{r+3}" fill="#150b14" opacity=".38"></circle><circle cx="{cx}" cy="{cy}" r="{r+4}" fill="{ring}"></circle><circle cx="{cx}" cy="{cy}" r="{r}" fill="{bg}"></circle><clipPath id="{i}{n}"><circle cx="{cx}" cy="{cy}" r="{r}"></circle></clipPath><g clip-path="url(#{i}{n})"><g transform="translate({cx-r} {cy-r}) scale({k})">{face(n,mode)}</g></g><circle cx="{cx+27}" cy="{cy+27}" r="15" fill="{lab[0]}" stroke="{ring}" stroke-width="2"></circle><text x="{cx+27}" y="{cy+33}" text-anchor="middle" font-size="18" font-weight="700" fill="{lab[1]}">{l}</text></g>'
def board(t,i,mob):
    fs=24 if mob else 17
    ink={1:'#2b2622',2:'#2a1512',3:'#1a1026'}[t]; ax={1:'#5c534b',2:'#fff3dc',3:'#e9dcf4'}[t]
    pad=36 if mob else 34
    o=f'<svg role="img" aria-label="Plattegrond van zes bij zes met Bar, Keuken, Balzaal en Hal. Femke staat op rij 2, kolom 2 en Ruben op rij 5, kolom 5." viewBox="{-pad} {-pad} {600+pad+8} {600+pad+(20 if t==3 else 8)}" style="display: block; width: 100%; height: auto; font-family: inherit">'+floors(i,t)
    for k in range(6):
        o+=f'<text x="{k*100+50}" y="-12" text-anchor="middle" font-size="{fs}" font-weight="600" fill="{ax}">{k+1}</text><text x="-17" y="{k*100+56}" text-anchor="middle" font-size="{fs}" font-weight="600" fill="{ax}">{k+1}</text>'
    if t==3: o+='<rect x="-6" y="4" width="612" height="614" rx="6" fill="#0d0614" opacity=".7"></rect>'
    for n,c,r,w,h in RECT: o+=f'<rect x="{c*100}" y="{r*100}" width="{w*100}" height="{h*100}" fill="url(#{i}{n})"></rect>'
    if t>=2: # vloerkleden: alleen decoratie
        kl=('#b3312a','#f6e3b8') if t==2 else ('#5a2140','#e2b877')
    lc={1:'#2b2622',2:'#3a1c10',3:'#1a0d1c'}[t]
    o+=f'<g stroke="{lc}" stroke-opacity="{.2 if t==1 else .32}" stroke-width="1.500">'+''.join(f'<path d="M{k*100} 0V600M0 {k*100}H600"></path>' for k in range(1,6))+'</g>'
    if t==3:
        # donkere hoeken en lamplicht
        for n,c,r,w,h in RECT: o+=f'<rect x="{c*100}" y="{r*100}" width="{w*100}" height="{h*100}" fill="#1d1033" opacity=".14"></rect>'
        for cx,cy,r in((150,95,185),(450,95,185),(200,400,270),(500,400,220)): o+=f'<ellipse cx="{cx}" cy="{cy}" rx="{min(r,200 if cx!=500 else 105)}" ry="{r if cy>200 else 98}" fill="url(#{i}L)"></ellipse>'
    for r,c in BLOCK: o+=f'<rect x="{c*100}" y="{r*100}" width="100" height="100" fill="url(#{i}X)"></rect>'
    o+=stool(100,0,t)+stool(100,100,t)+table(300,100,t)+plant(400,200,t)+statue(200,300,t)+piano(100,500,t)
    dimc={1:('#2b2622',.17),2:('#1c1030',.27),3:('#160a2a',.4)}[t]
    for r,c in DIM: o+=f'<rect x="{c*100}" y="{r*100}" width="100" height="100" fill="{dimc[0]}" opacity="{dimc[1]}"></rect>'
    xc={1:'#8f2c26',2:'#c8321f',3:'#ff8d7a'}[t]
    for r,c in CROSS: o+=f'<path d="M{c*100+30} {r*100+38}L{c*100+70} {r*100+78}M{c*100+70} {r*100+38}L{c*100+30} {r*100+78}" stroke="{xc}" stroke-width="7" stroke-linecap="round"></path>'
    W='M300 0V200M0 200H600M400 200V600'
    if t==1: o+=f'<path d="{W}M0 0H600V600H0Z" fill="none" stroke="{ink}" stroke-width="7" stroke-linejoin="miter"></path>'
    if t==2: o+=f'<path d="{W}" fill="none" stroke="#1c1030" stroke-width="14" opacity=".28" transform="translate(5 6)"></path><path d="{W}M0 0H600V600H0Z" fill="none" stroke="{ink}" stroke-width="13" stroke-linejoin="round"></path><path d="{W}M0 0H600V600H0Z" fill="none" stroke="#fff3dc" stroke-width="4" stroke-linejoin="round"></path>'
    if t==3:
        o+=f'<g opacity=".5" fill="#0d0518"><rect x="308" y="6" width="22" height="194"></rect><rect x="6" y="222" width="594" height="20"></rect><rect x="408" y="222" width="22" height="378"></rect><rect x="6" y="18" width="588" height="14"></rect><rect x="6" y="6" width="16" height="594"></rect></g>'
        o+=f'<g fill="url(#{i}W)"><rect x="-8" y="0" width="616" height="20"></rect><rect x="0" y="200" width="600" height="22"></rect><rect x="-8" y="600" width="616" height="18"></rect></g>'
        o+=f'<path d="{W}M0 0H600V600H0Z" fill="none" stroke="#f1e2cf" stroke-width="15" stroke-linejoin="miter"></path><path d="{W}M0 0H600V600H0Z" fill="none" stroke="#b79fc9" stroke-width="3" transform="translate(0 5)"></path>'
    # kamernamen
    for n,(nm,r,c) in NAMES.items():
        x=c*100+(12 if t!=3 else 14); y=r*100+(26 if t!=3 else 25); s=fs+(1 if t==3 else 0)
        if t==1: o+=f'<text x="{x}" y="{y+ (4 if mob else 0)}" font-size="{s}" font-weight="700" fill="#3d3530">{nm}</text>'
        else:
            w={'Bar':1.75,'Keuken':3.6,'Balzaal':3.55,'Hal':1.6}[nm]*s+18; y+= (6 if mob else 0); f=('#2a1512','#fff3dc') if t==2 else ('#f4e3c3','#2a1838')
            o+=f'<rect x="{x-2}" y="{y-s}" width="{w:.0f}" height="{s*1.45:.0f}" rx="{3 if t==3 else 12}" fill="{f[0]}"></rect><text x="{x+7}" y="{y+s*.07:.1f}" font-size="{s}" font-weight="700" fill="{f[1]}">{nm}</text>'
    for n,l,_,_,pos,_ in P:
        if pos: o+=token(n,l,pos[1]*100+50,pos[0]*100+56,t,i)
    return o+'</svg>'

def portrait(n,t,w,h,rad,extra=''):
    mode={1:'ink',2:'flat',3:'noir'}[t]; bg={1:'#efe2c8',2:F[n][3],3:'#4a3566'}[t]
    return f'<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" style="flex: none; display: block; width: {w}; height: {h}; background: {bg}; border-radius: {rad}; {extra}">{face(n,mode)}</svg>'
def tick(on,c,bg):
    return f'<svg aria-hidden="true" viewBox="0 0 22 22" style="flex: none; width: 22px; height: 22px"><rect x="1.500" y="1.500" width="19" height="19" rx="5" fill="{c if on else bg}" stroke="{c}" stroke-width="2"></rect>'+(f'<path d="M6 11.500L9.800 15L16 7.500" fill="none" stroke="{bg}" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"></path>' if on else '')+'</svg>'

T={1:dict(bg='#f1e8d6',ink='#2b2622',mut='#5c534b',card='#fcf8ef',bd='#d8cdb8',acc='#8f2c26',acct='#fff',disp="'Fraunces', Georgia, serif",body="'Inter', system-ui, sans-serif",dw=600,tick='#2b2622'),
2:dict(bg='#0f5a52',ink='#2a1512',mut='#6a4a3e',card='#fff3dc',bd='#2a1512',acc='#c8321f',acct='#fff',disp="'Abril Fatface', Georgia, serif",body="'Figtree', system-ui, sans-serif",dw=400,tick='#2a1512'),
3:dict(bg='#21143a',ink='#f7ecdc',mut='#cbb9dc',card='#33224f',bd='#5b4480',acc='#e8574a',acct='#1d0f2c',disp="'Gloock', Georgia, serif",body="'Instrument Sans', system-ui, sans-serif",dw=400,tick='#f4e3c3')}
FONT={1:'Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=Inter:wght@400;500;600;700',2:'Abril+Fatface&family=Figtree:wght@400;500;600;700;800',3:'Gloock&family=Instrument+Sans:wght@400;500;600;700'}

def status(pos): return f'Rij {pos[0]+1}, kolom {pos[1]+1}' if pos else 'Nog niet geplaatst'
def clues(cl,t):
    T_=T[t]; bg=T_['card']; o='<div style="display: flex; flex-direction: column; gap: 8px">'
    for s,on in cl:
        o+=f'<label style="display: flex; gap: 10px; align-items: flex-start; font-size: 15px; line-height: 22px; color: {T_["mut"] if on else T_["ink"]}; text-decoration: {"line-through" if on else "none"}">{tick(on,T_["tick"],bg)}<span>{s}</span></label>'
    return o+'</div>'
def card(p,t):
    n,l,ro,ge,pos,cl=p; T_=T[t]; sel=n==SEL; vic=ro=='Slachtoffer'
    if t==1:
        return f'<div style="display: flex; gap: 14px; padding: 14px; background: {T_["card"]}; border: {"2px solid #2b2622" if sel else "1px solid "+T_["bd"]}; border-radius: 6px; box-shadow: 0 10px 18px -14px rgba(43,38,34,.6)">{portrait(n,1,"76px","92px","3px","border: 1px solid "+("#8f2c26" if vic else "#b9a98a"))}<div style="flex: 1; display: flex; flex-direction: column; gap: 8px"><div><h3 style="margin: 0; font: 600 21px/1.15 {T_["disp"]}">{n}</h3><div style="font-size: 13px; line-height: 20px; color: {T_["mut"]}"><strong style="color: {T_["acc"] if vic else T_["mut"]}">{ro}</strong>, {ge}</div><div style="font-size: 13px; line-height: 18px; color: {T_["mut"]}">{status(pos)}</div></div>{clues(cl,t)}</div></div>'
    if t==2:
        bg=F[n][3]
        return f'<div style="display: flex; flex-direction: column; background: {T_["card"]}; border: 3px solid {"#c8321f" if sel else T_["bd"]}; border-radius: 16px; overflow: hidden; box-shadow: {"0 0 0 4px #fff3dc, 0 14px 0 -4px #07322e" if sel else "0 6px 0 #07322e"}"><div style="display: flex; align-items: flex-end; gap: 10px; height: 104px; padding-left: 8px; background: {bg}">{portrait(n,2,"104px","104px","0")}<div style="align-self: center; color: #2a1512"><h3 style="margin: 0; font: 400 25px/1.1 {T_["disp"]}">{n}</h3><div style="font-size: 13px; line-height: 19px; font-weight: 700">{ro}, {ge}</div></div></div><div style="flex: 1; display: flex; flex-direction: column; gap: 10px; padding: 12px 14px 14px; border-top: 3px solid #2a1512"><div style="align-self: flex-start; padding: 2px 10px; border-radius: 99px; background: {"#0f5a52" if pos else "#f0dcb6"}; color: {"#fff" if pos else "#5a3a2e"}; font-size: 13px; line-height: 20px; font-weight: 700">{status(pos)}</div>{clues(cl,t)}</div></div>'
    return f'<div style="display: flex; background: {T_["card"]}; border: 2px solid {"#f4e3c3" if sel else T_["bd"]}; border-radius: 10px; overflow: hidden; box-shadow: {"0 0 34px rgba(255,205,130,.38)" if sel else "0 14px 24px -14px #0b0416"}"><div style="flex: none; width: 104px; display: flex; background: linear-gradient(200deg, {"#8a3140" if vic else "#7d5fa6"}, #2a1945)">{portrait(n,3,"104px","100%","0","background: none; min-height: 132px")}</div><div style="flex: 1; display: flex; flex-direction: column; gap: 9px; padding: 13px 14px 14px"><div><h3 style="margin: 0; font: 400 24px/1.1 {T_["disp"]}">{n}</h3><div style="font-size: 13px; line-height: 20px; color: {"#ffab9e" if vic else T_["mut"]}; font-weight: 600">{ro}, {ge}</div><div style="font-size: 13px; line-height: 18px; color: {T_["mut"]}">{status(pos)}</div></div>{clues(cl,t)}</div></div>'

def btn(txt,t,kind):
    s={1:{'p':'background: #2b2622; color: #fcf8ef; border: 2px solid #2b2622; border-radius: 6px','s':'background: #fcf8ef; color: #2b2622; border: 2px solid #2b2622; border-radius: 6px'},
    2:{'p':'background: #c8321f; color: #fff; border: 3px solid #2a1512; border-radius: 14px; box-shadow: 0 5px 0 #2a1512','s':'background: #fff3dc; color: #2a1512; border: 3px solid #2a1512; border-radius: 14px; box-shadow: 0 5px 0 #2a1512'},
    3:{'p':'background: #f4e3c3; color: #21143a; border: 2px solid #f4e3c3; border-radius: 8px; box-shadow: 0 0 26px rgba(255,205,130,.35)','s':'background: #33224f; color: #f7ecdc; border: 2px solid #8b70b3; border-radius: 8px'}}[t][kind]
    return f'<button type="button" style="min-height: 48px; padding: 0 18px; font: 700 15px/1.2 {T[t]["body"]}; {s}">{txt}</button>'
def buttons(t): return f'<div style="display: flex; flex-wrap: wrap; gap: 12px">{btn("Controleer oplossing",t,"p")}{btn("Geef een hint",t,"s")}{btn("Wis het bord",t,"s")}</div>'
def legend(t):
    c={1:'#4a423b',2:'#e9f3ea',3:'#d9c9e8'}[t]; w={1:'#2b2622',2:'#fff3dc',3:'#f1e2cf'}[t]
    i=[('Hier kan niemand staan',f'<rect width="18" height="18" fill="{"#e6d9bf" if t<3 else "#8a6a4a"}"></rect><path d="M-2 8L8 -2M2 16L16 2M10 20L20 10" stroke="#2b1c22" stroke-width="2.500"></path>'),('Muur tussen kamers',f'<rect y="6" width="18" height="6" fill="{w}"></rect>'),('Rij of kolom al bezet',f'<rect width="18" height="18" fill="{"#a89c88" if t<3 else "#120920"}" stroke="{w}" stroke-width="1"></rect>')]
    return f'<div style="display: flex; flex-wrap: wrap; gap: 8px 20px; font-size: 13px; line-height: 18px; color: {c}">'+''.join(f'<span style="display: inline-flex; gap: 8px; align-items: center"><svg aria-hidden="true" viewBox="0 0 18 18" style="width: 18px; height: 18px">{s}</svg>{n}</span>' for n,s in i)+'</div>'
def picker(t):
    a={1:('background: #2b2622; color: #fcf8ef','color: #2b2622','border: 2px solid #2b2622; border-radius: 6px'),2:('background: #fff3dc; color: #2a1512','color: #fff3dc','border: 3px solid #fff3dc; border-radius: 14px'),3:('background: #f4e3c3; color: #21143a','color: #f7ecdc','border: 2px solid #f4e3c3; border-radius: 8px')}[t]
    return f'<nav aria-label="Graad" style="display: inline-flex; align-self: flex-start; overflow: hidden; {a[2]}; {"background: rgba(33,20,58,.72)" if t==3 else ""}"><a href="#" aria-current="page" style="padding: 11px 18px; font-size: 15px; line-height: 22px; font-weight: 700; text-decoration: none; {a[0]}">Makkelijk</a><a href="#" style="padding: 11px 18px; font-size: 15px; line-height: 22px; font-weight: 600; {a[1]}">Gemiddeld</a></nav>'

def window(x,y,w,h,lit,fig=False):
    c='#ffd48a' if lit else '#2c1c4a'; o=f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{c}"></rect>'
    if fig: o+=f'<path d="M{x+w*.3} {y+h}V{y+h*.62}Q{x+w*.5} {y+h*.44} {x+w*.74} {y+h*.62}V{y+h}Z" fill="#3a1a2e"></path><circle cx="{x+w*.52}" cy="{y+h*.38}" r="{w*.17}" fill="#3a1a2e"></circle>'
    return o+f'<path d="M{x+w/2} {y}V{y+h}M{x} {y+h*.5}H{x+w}" stroke="#1a0f2e" stroke-width="2.500"></path><rect x="{x-3}" y="{y+h}" width="{w+6}" height="4" fill="#5b4480"></rect>'
def scene(i,mob):
    rnd=random.Random(7); vb='650 -215 420 645' if mob else '0 0 1280 430'
    o=f'<svg role="img" aria-label="Een landhuis op een heuvel bij volle maan. In één raam staat een silhouet." viewBox="{vb}" preserveAspectRatio="xMidYMax slice" style="position: absolute; inset: 0; width: 100%; height: 100%"><defs><linearGradient id="{i}s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a1a57"></stop><stop offset=".65" stop-color="#7a4a86"></stop><stop offset="1" stop-color="#d8867f"></stop></linearGradient><radialGradient id="{i}m"><stop offset="0" stop-color="#fff2cf" stop-opacity=".65"></stop><stop offset="1" stop-color="#fff2cf" stop-opacity="0"></stop></radialGradient><linearGradient id="{i}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#38235c"></stop><stop offset="1" stop-color="#21143a"></stop></linearGradient></defs><rect y="{-620 if mob else 0}" width="1280" height="{1050 if mob else 430}" fill="url(#{i}s)"></rect>'
    for _ in range(60):
        sx,sy=rnd.randint(0,1280),rnd.randint(-210 if mob else 4,40 if mob else 190)
        if not mob and sx<620 and sy>40: continue
        o+=f'<circle cx="{sx}" cy="{sy}" r="{rnd.choice([1,1.3,1.8])}" fill="#fff" opacity="{rnd.choice([.5,.7,.9])}"></circle>'
    o+=f'<g transform="{"translate(195 -40) scale(.75)" if mob else "translate(0 0)"}"><circle cx="1108" cy="112" r="170" fill="url(#{i}m)"></circle><circle cx="1108" cy="112" r="62" fill="#fff0cd"></circle><g fill="#ecd3a8"><circle cx="1090" cy="98" r="11"></circle><circle cx="1126" cy="126" r="15"></circle><circle cx="1120" cy="84" r="7"></circle></g></g>'
    o+='<path d="M640 150C680 128 716 146 742 138C776 120 806 142 850 146C800 156 700 160 640 150ZM1020 168C1070 146 1110 166 1150 156C1190 146 1230 160 1270 164C1200 178 1080 180 1020 168Z" fill="#e9b3a6" opacity=".5"></path>'
    o+='<path d="M0 330C160 262 300 312 460 286C640 250 760 250 960 268C1090 280 1190 250 1280 268V430H0Z" fill="#573470"></path>'
    # huis
    o+='<g><path d="M742 330V196H1010V330Z" fill="#432a66"></path><path d="M930 330V196H1010V330Z" fill="#331f52"></path><path d="M726 200L776 138H978L1026 200Z" fill="#241340"></path><path d="M930 200L952 138H978L1026 200Z" fill="#1a0d31"></path><path d="M690 330V150H760V330Z" fill="#4c3072"></path><path d="M740 330V150H760V330Z" fill="#38225a"></path><path d="M678 154L725 74L772 154Z" fill="#2a1748"></path><path d="M725 74L772 154H738Z" fill="#1c0f34"></path><path d="M725 74V52M725 54L743 60L725 66" stroke="#1c0f34" stroke-width="3" fill="#c94b4b"></path><path d="M836 200L876 142L916 200V330H836Z" fill="#533579"></path><path d="M828 204L876 130L924 204L912 206L876 150L840 206Z" fill="#241340"></path><path d="M800 138V104H822V138ZM946 138V98H970V138Z" fill="#2f1b4f"></path><path d="M796 100H826V108H796ZM942 94H974V102H942Z" fill="#1c0f34"></path>'
    o+='<path d="M958 88C950 74 972 66 960 50C952 38 966 28 976 24" fill="none" stroke="#cda6c4" stroke-width="9" stroke-linecap="round" opacity=".45"></path>'
    for a in((712,174,24,34,1),(712,238,24,34,0),(712,290,24,30,1),(776,222,26,38,1),(776,284,26,34,1),(862,178,28,36,1,1),(942,222,26,38,0),(978,222,22,38,1),(942,284,26,34,1),(978,284,22,34,1),(806,222,20,38,0)): o+=window(*a[:4],bool(a[4]),len(a)>5)
    o+='<path d="M856 330V276C856 254 896 254 896 276V330Z" fill="#ffc978"></path><path d="M861 330V278C861 260 891 260 891 278V330Z" fill="#6e2436"></path><circle cx="885" cy="302" r="2.500" fill="#ffd48a"></circle><path d="M846 330H906L914 340H838Z" fill="#b79fc9"></path></g>'
    o+=f'<path d="M0 372C200 316 420 356 640 332C820 316 1040 320 1280 350V430H0Z" fill="url(#{i}g)"></path><path d="M856 340C850 360 790 376 770 430H930C920 390 900 360 896 340Z" fill="#a9748a" opacity=".55"></path>'
    def tree(x,y,s,c): return f'<g transform="translate({x} {y}) scale({s})" fill="{c}"><path d="M-4 0V-40H4V0Z"></path><path d="M0 -150C16 -110 30 -88 24 -84L16 -86C28 -62 40 -46 34 -42L22 -45C32 -26 42 -18 34 -14C14 -8 -14 -8 -34 -14C-42 -18 -32 -26 -22 -45L-34 -42C-40 -46 -28 -62 -16 -86L-24 -84C-30 -88 -16 -110 0 -150Z"></path></g>'
    for x,y,s,c in((655,342,.95,'#2c1a4c'),(1060,340,1.05,'#2c1a4c'),(1100,350,.75,'#26153f'),(1180,372,1.45,'#1b0f30'),(1244,384,1.7,'#170c29'),(622,372,1.25,'#1b0f30'),(560,362,.8,'#2c1a4c'),(470,372,.6,'#2c1a4c')): o+=tree(x,y,s,c)
    o+='<g stroke="#120820" stroke-width="4" stroke-linecap="round">'+''.join(f'<path d="M{x} 430V396"></path>' for x in list(range(630,772,18))+list(range(942,1270,18)))+'<path d="M622 408H770M940 408H1270" ></path></g>'
    return o+'<path d="M1010 74q7-9 13 0q6-9 13 0q-7-3-13 6q-6-9-13-6ZM960 52" fill="#1c0f34"></path></svg>'

def page(t,mob):
    T_=T[t]; i=f'm{t}{"t" if mob else "d"}'; w=390 if mob else 1280; px=16 if mob else 50
    title='Puzzel van 27&nbsp;december&nbsp;2026'
    link={1:'#8f2c26',2:'#fff3dc',3:'#f7ecdc'}[t]
    meta=f'<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; font-size: 15px; line-height: 22px; font-weight: 600"><span>Makkelijk</span><span>6 × 6</span><a href="#" style="color: {link}; padding: 11px 0">Spelregels</a></div>'
    brand=f'<div style="font-size: 16px; line-height: 22px; font-weight: 700">Daily Murdoku</div>'
    hs={1:46,2:46,3:56}[t] if not mob else {1:33,2:36,3:38}[t]
    h1=f'<h1 style="margin: 0; font: {T_["dw"]} {hs}px/1.08 {T_["disp"]}; text-wrap: balance">{title}</h1>'
    if t==1:
        head=f'<header style="display: flex; flex-direction: column; gap: 14px; padding: {24 if mob else 40}px {px}px 0"><div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px">{brand}{picker(1)}</div><div style="display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 4px 24px; padding-bottom: 10px; border-bottom: 3px double #2b2622">{h1}{meta}</div></header>'
    if t==2:
        faces=''.join(portrait(n,2,'86px','86px','99px','margin-left: -18px; border: 4px solid #2a1512') for n in F)
        head=f'<header style="background: #c8321f; color: #fff3dc; border-bottom: 6px solid #2a1512; padding: {22 if mob else 34}px {px}px {24 if mob else 34}px"><div style="display: flex; justify-content: space-between; align-items: center; gap: 20px"><div style="display: flex; flex-direction: column; gap: 14px">{brand}{h1}<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px 24px">{picker(2)}{meta}</div></div>'+('' if mob else f'<div style="flex: none; display: flex; padding-left: 18px">{faces}</div>')+'</div></header>'
    if t==3:
        head=f'<header style="position: relative; height: {600 if mob else 430}px; overflow: hidden; background: #2a1a57">{scene(i,mob)}<div style="position: relative; display: flex; flex-direction: column; gap: 14px; padding: {24 if mob else 54}px {px}px; max-width: {"100%" if mob else "600px"}">{brand}{h1}{picker(3)}{meta}</div></header>'
    bw={1:'padding: %s; background: #fcf8ef; border: 1px solid #d8cdb8; box-shadow: 0 18px 30px -20px rgba(43,38,34,.55)'%('4px' if mob else '14px'),2:'padding: %s; background: #7a3b1c; border: 5px solid #2a1512; border-radius: 18px; box-shadow: 0 10px 0 #07322e'%('4px' if mob else '14px'),3:'padding: %s; background: #2b1a48; border: 2px solid #5b4480; border-radius: 12px; box-shadow: 0 30px 50px -20px #0b0416'%('2px' if mob else '14px')}[t]
    dcol={1:T_['ink'],2:'#fff3dc',3:T_['ink']}[t]
    h2=lambda s:f'<h2 style="margin: 0; font: {T_["dw"]} 30px/1.15 {T_["disp"]}; color: {dcol}">{s}</h2>'
    gen=f'<div style="display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; background: {T_["card"]}; color: {T_["ink"]}; border: {"3px" if t==2 else "1px"} solid {T_["bd"]}; border-radius: {[0,6,16,10][t]}px"><h3 style="margin: 0; font: {T_["dw"]} 21px/1.2 {T_["disp"]}">Algemeen</h3>{clues([("Er was geen lege kamer.",0)],t)}</div>'
    cols='minmax(0, 1fr)' if mob else 'repeat(2, minmax(0, 1fr))'
    left=f'<div style="display: flex; flex-direction: column; gap: 18px"><div style="{bw}">{board(t,i,mob)}</div>{legend(t)}{buttons(t)}</div>'
    right=f'<section style="display: flex; flex-direction: column; gap: 16px">{h2("Het dossier")}<div style="display: grid; grid-template-columns: {cols}; gap: 16px; align-items: {"stretch"}">{"".join(card(p,t) for p in P)}</div>{gen}</section>'
    main=f'<main style="position: relative; display: grid; grid-template-columns: {"minmax(0, 1fr)" if mob else "minmax(0, 560px) minmax(0, 1fr)"}; gap: {28 if mob else 40}px; align-items: start; padding: {[0,24,32,28][t]}px {px}px 48px">{left}{right}</main>'
    bgx={1:'#f1e8d6',2:'#0f5a52',3:'#21143a'}[t]
    return i,f'''<div style="width: {w}px; box-sizing: border-box; background: {bgx}; color: {'#fff3dc' if t==2 else T_['ink']}; font-family: {T_['body']}">{head}{main}</div>'''.replace(f'grid-template-columns: {cols}; gap: 16px; align-items: stretch"',f'grid-template-columns: {cols}; gap: 16px; align-items: stretch; color: {T_["ink"]}"')
H={1:(1130,1960),2:(1240,2300),3:(1360,2300)}
try: H={int(k):v for k,v in json.load(open('heights.json')).items()}
except OSError: pass
N={1:'Mooi',2:'Mooier',3:'Mooist'}; S={1:'het dossier, verfijnd',2:'het bordspel',3:'de nacht van de moord'}
FILE={(1,0):'Main',(1,1):'Mooi-telefoon',(2,0):'Mooier',(2,1):'Mooier-telefoon',(3,0):'Mooist',(3,1):'Mooist-telefoon'}
boards={};order=[];notes={};y=0
for t in(1,2,3):
    for m in(0,1):
        i,body=page(t,m); f=FILE[t,m]+'.dc.html'; w=390 if m else 1280; h=H[t][m]
        ti=f'{N[t]}: {S[t]}'+(' (telefoon)' if m else '')
        open('project/'+f,'w').write(f'''<!doctype html>
<html lang="nl">
<head>
<meta charset="utf-8">
<title>{ti}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family={FONT[t].replace('&','&amp;')}&amp;display=swap">
<style>
body{{margin:0}}
</style>
</helmet>
{body}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
''')
        boards[f]=dict(x=1360 if m else 0,y=y,w=w,h=h,title=ti); order.append(f)
    y+=max(H[t])+120
json.dump(dict(v=3,createdOnFiles=dict(v=1,at=datetime.datetime.now(datetime.UTC).strftime('%Y-%m-%dT%H:%M:%SZ')),title='Daily Murdoku: mooi, mooier, mooist',launch=dict(view='canvas'),pages=[],boards=boards,order=order,notes=notes,designSystems=[]),open('project/canvas.json','w'),indent=1)
