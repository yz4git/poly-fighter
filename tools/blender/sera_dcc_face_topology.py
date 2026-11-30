"""Reference-led front facial retopology in Blender rest coordinates.
The source provides depth and the neck/ear/rear-head seam, NOT the topology
of the new face. The eyes and lips have explicit concentric edge loops.
"""
import math
from collections import Counter, defaultdict
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

def width(z):
    knots=[(1.55,.024),(1.58,.046),(1.61,.060),(1.65,.064),(1.69,.060),(1.72,.052),(1.74,.035)]
    for (a,x),(b,y) in zip(knots,knots[1:]):
        if z<=b:return x+(y-x)*max(0,min(1,(z-a)/(b-a)))
    return knots[-1][1]

def inside(p,ring):
    x,z=p
    result=False
    for a,b in zip(ring,ring[1:]+ring[:1]):
        if (a[1]>z)!=(b[1]>z) and x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0]:
            result=not result
    return result

def signed_area(ring):
    return sum(a[0]*b[1]-b[0]*a[1] for a,b in zip(ring,ring[1:]+ring[:1]))*.5

def retopologize_face(skin,eyes,armature,head_name,palette,mesh_object):
    skin.data.calc_loop_triangles()
    points=[skin.matrix_world@v.co for v in skin.data.vertices]
    weights=[{skin.vertex_groups[g.group].name:g.weight for g in v.groups} for v in skin.data.vertices]
    tris=[tuple(t.vertices) for t in skin.data.loop_triangles]
    # Only the front facial disc. Keep all non-selected source triangles.
    removed=[]
    for i,t in enumerate(tris):
        c=sum((points[j] for j in t),Vector((0,0,0)))/3
        if 1.56<c.z<1.725 and abs(c.x)<width(c.z) and c.y<-.025:removed.append(i)
    if not removed:raise RuntimeError('Empty facial disc')
    removed=set(removed)
    count=Counter(tuple(sorted((t[j],t[(j+1)%3]))) for i,t in enumerate(tris) if i in removed for j in range(3))
    adj=defaultdict(list)
    for (a,b),n in count.items():
        if n==1:adj[a].append(b);adj[b].append(a)
    if not adj or any(len(v)!=2 for v in adj.values()):
        raise RuntimeError('Facial cut is not a simple boundary: '+str(Counter(map(len,adj.values()))))
    start=min(adj);boundary=[start];previous=-1
    while True:
        nxt=next(v for v in adj[boundary[-1]] if v!=previous)
        if nxt==start:break
        if nxt in boundary:raise RuntimeError('Repeated facial boundary vertex')
        previous=boundary[-1];boundary.append(nxt)
    if len(boundary)!=len(adj):raise RuntimeError('More than one facial cut boundary')
    outer=[(points[i].x,points[i].z) for i in boundary]
    if signed_area(outer)<0:boundary.reverse();outer.reverse()
    # Use source only as a depth field; use the real eyeball for lid fitting.
    head_tris=[t for t in tris if max(points[i].z for i in t)>1.53]
    bvh=BVHTree.FromPolygons(points,head_tris,all_triangles=True)
    eye_points=[eyes.matrix_world@v.co for v in eyes.data.vertices]
    eyes.data.calc_loop_triangles()
    eye_bvh=BVHTree.FromPolygons(eye_points,[tuple(t.vertices) for t in eyes.data.loop_triangles],all_triangles=True)
    def depth(x,z):
        hit=bvh.ray_cast(Vector((x,-.35,z)),Vector((0,1,0)),.7)[0]
        if hit is None:raise RuntimeError('Face depth miss: '+str((x,z)))
        return hit.y
    coords=list(outer)
    global_ids=list(boundary)
    constrained=[];patch_faces=[];patch_slots=[];holes=[]
    def edge_ring(ids):
        constrained.extend((a,b) for a,b in zip(ids,ids[1:]+ids[:1]))
    edge_ring(list(range(len(outer))))
    def point(x,z,y=None):
        if not inside((x,z),outer):raise RuntimeError('Facial landmark outside seam: '+str((x,z)))
        if y is None:y=depth(x,z)
        gid=len(points);points.append(Vector((x,y,z)));weights.append({head_name:1.})
        idx=len(coords);coords.append((x,z));global_ids.append(gid)
        return idx
    def bridge(a,b,slot):
        for j in range(len(a)):
            k=(j+1)%len(a)
            f=[a[j],a[k],b[k],b[j]]
            if signed_area([coords[i] for i in f])<0:f.reverse()
            patch_faces.append(tuple(global_ids[i] for i in f));patch_slots.append(slot)
    # Anatomical almond apertures, 16 vertices each, with three dedicated
    # quad rings: brow/cheek transition, lid volume, and eye-sphere margin.
    n=16
    for sign in (-1,1):
        ep=[p for p in eye_points if p.x*sign>0]
        cx=(min(p.x for p in ep)+max(p.x for p in ep))*.5
        cz=(min(p.z for p in ep)+max(p.z for p in ep))*.5
        rings=[]
        for row,(rx,rz) in enumerate(((.021,.013),(.0170,.0080),(.0128,.0045))):
            ids=[]
            for k in range(n):
                a=2*math.pi*k/n
                dx=rx*math.cos(a)
                x=cx+sign*dx;z=cz+rz*math.sin(a)*(.72 if math.sin(a)<0 else 1)+.18*dx
                y=depth(x,z)
                eye_hit=eye_bvh.ray_cast(Vector((x,-.35,z)),Vector((0,1,0)),.7)[0]
                if row==2:
                    if eye_hit is None:raise RuntimeError('Lid missed eye sphere')
                    y=eye_hit.y-.0010
                elif eye_hit is not None:y=min(y,eye_hit.y-(.0017 if row==1 else .0005))
                ids.append(point(x,z,y))
            if signed_area([coords[i] for i in ids])<0:ids.reverse()
            rings.append(ids)
        edge_ring(rings[0]);holes.append([coords[i] for i in rings[0]])
        bridge(rings[0],rings[1],0);bridge(rings[1],rings[2],0)
    # Closed lips: a broad perioral support loop, shaped vermilion border
    # and a narrow center crease. No artificial open mouth or detached lip box.
    rings=[]
    for row,(rx,rz) in enumerate(((.027,.010),(.0210,.0039),(.018,.00065))):
        ids=[]
        for k in range(n):
            a=2*math.pi*k/n;x=rx*math.cos(a)
            s=math.sin(a);z=1.590+rz*s*(.82 if s<0 else 1)+(.0015*(1-abs(x)/rx) if row==1 and s>0 else 0)
            y=depth(x,z)-(.0012 if row==1 else .0006 if row==2 else 0)
            ids.append(point(x,z,y))
        rings.append(ids)
    edge_ring(rings[0]);holes.append([coords[i] for i in rings[0]])
    bridge(rings[0],rings[1],0);bridge(rings[1],rings[2],1)
    patch_faces.append(tuple(global_ids[i] for i in rings[2]));patch_slots.append(2)
    # Explicit nasal ridge, tip, alar and cheek control points. These
    # are new vertices, not old vertex indices copied to a denser grid.
    guides=[(0,1.705),(0,1.685),(0,1.665),(0,1.650),(0,1.635),(0,1.621),(0,1.612),(0,1.605),(0,1.574)]
    for sign in (-1,1):
        guides.extend((sign*x,z) for x,z in [(.010,1.674),(.010,1.650),(.010,1.633),(.013,1.619),(.018,1.609),(.023,1.620),(.024,1.638),(.034,1.625),(.040,1.634),(.046,1.615),(.038,1.603),(.043,1.684),(.029,1.703),(.018,1.574)])
    for x,z in guides:
        if not inside((x,z),outer) or any(inside((x,z),r) for r in holes):continue
        y=depth(x,z)
        # Narrow nasal bridge, gently raised cheek and sharper tip.
        if abs(x)<.015 and 1.611<=z<=1.65:
            # Reduce the source's abrupt nose-tip/alar depth transition.
            t=max(0.,1-abs(z-1.618)/.018)
            y+=.003*t*(1-abs(x)/.015)
        if abs(x)>.025 and 1.61<z<1.64:y-=.0015
        point(x,z,y)
    # CDT only sees boundary and outer feature rings. Inner lid/lip rings
    # are authored quads and must not be remeshed by the triangulator.
    inner=set()
    for f in patch_faces:
        inner.update(f)
    constraint_ids={i for e in constrained for i in e}
    active=[i for i,g in enumerate(global_ids) if i in constraint_ids or g not in inner]
    remap={i:j for j,i in enumerate(active)}
    verts=[Vector(coords[i]) for i in active]
    edges=[(remap[a],remap[b]) for a,b in constrained]
    result=delaunay_2d_cdt(verts,edges,[list(range(len(outer)))],1,1e-7)
    cv,ce,cf,orig_v,orig_e,orig_f=result
    if any(len(v)!=1 for v in orig_v):raise RuntimeError('Unexpected CDT split or coincident landmark')
    mapped=[active[v[0]] for v in orig_v]
    for f in cf:
        ids=[mapped[i] for i in f]
        c=tuple(sum(coords[i][k] for i in ids)/len(ids) for k in (0,1))
        if any(inside(c,r) for r in holes):continue
        if not inside(c,outer):continue
        if signed_area([coords[i] for i in ids])<0:ids.reverse()
        patch_faces.append(tuple(global_ids[i] for i in ids));patch_slots.append(0)
    # Check exact seam connectivity: all outer edges occur once in the
    # patch; every inner edge except the two intentional apertures twice.
    pc=Counter(tuple(sorted((f[j],f[(j+1)%len(f)]))) for f in patch_faces for j in range(len(f)))
    if any(pc[tuple(sorted((a,b)))]!=1 for a,b in zip(boundary,boundary[1:]+boundary[:1])):
        raise RuntimeError('Retopology does not match the preserved face seam')
    if any(n>2 for n in pc.values()):raise RuntimeError('Nonmanifold new facial patch')
    if sum(n==1 for n in pc.values())!=len(boundary)+2*16:
        raise RuntimeError('Unexpected holes in new facial patch')
    keep=[t for i,t in enumerate(tris) if i not in removed]
    faces=keep+patch_faces;slots=[0]*len(keep)+patch_slots
    # Preserve existing per-corner UVs outside the replaced disc.
    layer=skin.data.uv_layers.active
    uv=[]
    for i,t in enumerate(skin.data.loop_triangles):
        if i not in removed:uv.append([tuple(layer.data[l].uv) for l in t.loops] if layer else [(0,0)]*3)
    uv.extend([[(.5+points[i].x/.16,(points[i].z-1.53)/.24) for i in f] for f in patch_faces])
    used=sorted({i for f in faces for i in f});mapping={v:i for i,v in enumerate(used)}
    obj=mesh_object('SERA_Skin_Retopo',[points[i] for i in used],
        [tuple(mapping[i] for i in f) for f in faces],[weights[i] for i in used],
        armature,[palette['skin'],palette['lip'],palette['lipCrease']],slots,uv)
    obj['facialTopology']='SERA_AUTHORED_FACE_V2'
    obj['eyeLoopCount']=6;obj['lipLoopCount']=3
    stats=dict(removedTriangles=len(removed),seamVertices=len(boundary),newFaces=len(patch_faces),
               newQuads=sum(len(f)==4 for f in patch_faces),eyeLoops=6,lipLoops=3,
               newVertices=len(points)-len(weights[:len(skin.data.vertices)]),intentionalEyeBoundaryEdges=32)
    bpy.data.objects.remove(skin,do_unlink=True)
    return obj,stats


def author_brows(bvh,head_name,armature,palette,mesh_object):
    """Two tapered, independently authored brows following the new face.
    Replaces the original 1480-triangle eyebrow object, not an overlay."""
    points=[];faces=[]
    guide=[(.014,1.675,.0025),(.020,1.676,.0027),(.027,1.679,.0025),
           (.035,1.682,.0022),(.043,1.6825,.0018),(.050,1.680,.00125),
           (.057,1.676,.00045)]
    for sign in (-1,1):
        start=len(points)
        for x,z,half in guide:
            for offset in (-1,0,1):
                zz=z+offset*half
                hit=bvh.ray_cast(Vector((sign*x,-.35,zz)),Vector((0,1,0)),.7)[0]
                if hit is None:raise RuntimeError('Authored brow missed face')
                points.append(Vector((sign*x,hit.y-(.0015 if offset==0 else .0007),zz)))
        for j in range(len(guide)-1):
            for k in range(2):
                a=start+j*3+k;b=a+3;c=a+1;d=b+1
                face=(a,b,d,c)
                faces.append(face if sign>0 else tuple(reversed(face)))
    obj=mesh_object('SERA_Brows_Authored',points,faces,[{head_name:1} for _ in points],armature,[palette['hair']])
    for p in obj.data.polygons:p.use_smooth=True
    return obj,dict(vertices=len(points),quads=len(faces))
