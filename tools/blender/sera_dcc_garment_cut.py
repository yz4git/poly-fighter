"""Continuous material/garment boundaries on the original rigged surface.

Clip each source triangle by linearly interpolated signed region fields.
All cuts preserve source positions, UV corners and interpolated skinning;
no browser shader or second concealed body surface is required.
"""
from sera_dcc_reference_fit import BELT_SHIFT

def mix(a,b,t):
    p,w,uv,fields,provenance=a
    q,v,uv2,fields2,prov2=b
    def blend_dict(x,y):
        return {k:x.get(k,0)*(1-t)+y.get(k,0)*t for k in x.keys()|y.keys()}
    return (p.lerp(q,t),blend_dict(w,v),None if uv is None else tuple(x+(y-x)*t for x,y in zip(uv,uv2)),
            blend_dict(fields,fields2),blend_dict(provenance,prov2))

def split(poly,key):
    yes=[];no=[]
    if not poly:return yes,no
    # A polygon exactly on a border belongs to only one side.
    if all(v[3][key]>=0 for v in poly):return poly,[]
    if all(v[3][key]<=0 for v in poly):return [],poly
    for i,b in enumerate(poly):
        a=poly[i-1]
        va,vb=a[3][key],b[3][key]
        if (va<0<vb) or (vb<0<va):
            mid=mix(a,b,va/(va-vb))
            mid[3][key]=0.
            yes.append(mid);no.append(mid)
        if vb>=0:yes.append(b)
        if vb<=0:no.append(b)
    return yes,no

def fields(p,ws):
    x,y,z=abs(p.x),p.y,p.z
    arm=sum(w for n,w in ws.items() if n.lower().startswith(('upperarm','lowerarm','hand','thumb','index','middle','ring','pinky')))
    trunk=sum(w for n,w in ws.items() if n.lower().startswith(('spine','pelvis','clavicle')))
    # Reference neckline drops at the front center; keep the back and
    # shoulder strap height unchanged. Cut the actual geometry, not shader color.
    front=max(0.,min(1.,(-y+.005)/.045))
    neckline=1.495-front*max(0.,.079-.76*x)
    return {
        'gloves':min(x-.285,.705-x,arm-.42),
        'top':min(z-1.225,neckline-z,.181-x,trunk-.30,.48-arm),
        'shorts':min(z-.860,1.070+BELT_SHIFT-z,.24-x),
        'boots':.744-z,
        'insert':min(-y+.008,.073+.14*(1.48-z)-x),
        'belt':z-(1.018+BELT_SHIFT),
        'shin':max(min(z-.095,.50-z,-y+.048,.025-abs(x-.115)),min(.105-z,-y-.012)),
    }

def partition_triangle(poly):
    result=[]
    for name,key,detail in [('Gloves','gloves',None),('Top','top','insert'),
                            ('Shorts','shorts','belt'),('Boots','boots','shin')]:
        region,poly=split(poly,key)
        if detail:
            a,b=split(region,detail)
            result.extend([(name,0 if name=='Top' else 1,a),(name,1 if name=='Top' else 0,b)])
        else:result.append((name,0,region))
    result.append(('Skin',0,poly))
    return result

def triangulate(poly):
    for i in range(1,len(poly)-1):
        a,b,c=poly[0],poly[i],poly[i+1]
        if (b[0]-a[0]).cross(c[0]-a[0]).length*.5>1e-10:
            yield a,b,c

def weight_limit(ws):
    values=sorted(((n,w) for n,w in ws.items() if w>1e-7),key=lambda item:(-item[1],item[0]))[:4]
    total=sum(w for _,w in values)
    return {n:w/total for n,w in values}

def provenance_key(vertex):
    return tuple(sorted((i,round(v,8)) for i,v in vertex[4].items() if abs(v)>1e-8))
