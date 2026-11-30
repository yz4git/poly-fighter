"""Artist-authored hair rails and closed swept fringe for SERA.
All coordinates are in the native female bind-space; the surface is
fitted in Blender and exported, with no runtime geometry generation.
"""
import math
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# Columns are explicit cross-sections of the hairline, not radial
# offsets of a helmet. The lower ends define pointed asymmetric bangs.
OUTLINE=[
    (-.067,1.681,1.713),(-.053,1.674,1.734),(-.040,1.687,1.747),
    (-.025,1.674,1.754),(-.010,1.690,1.757),(.008,1.699,1.757),
    (.025,1.708,1.754),(.041,1.690,1.747),(.054,1.678,1.734),(.067,1.665,1.713)
]

def head_surface(obj):
    p=[obj.matrix_world@v.co for v in obj.data.vertices]
    obj.data.calc_loop_triangles()
    tris=[tuple(t.vertices) for t in obj.data.loop_triangles if min(p[i].z for i in t.vertices)>1.53]
    return BVHTree.FromPolygons(p,tris,all_triangles=True)

def make_fringe(bvh,head_name,armature,palette,mesh_object):
    columns=(len(OUTLINE)-1)*2+1;rows=10;stride=rows+1
    p=[];f=[];slots=[]
    # Surface rails: a pronounced diagonal sweep with broad clump crests
    # and narrow shared valleys. Adjacent columns share vertices.
    for side in (0,1):
        for i in range(columns):
            q=min(len(OUTLINE)-2,i//2);t=i/2-q
            x,lo,hi=[a+(b-a)*t for a,b in zip(OUTLINE[q],OUTLINE[q+1])]
            for k in range(rows+1):
                u=k/rows;z=lo+(hi-lo)*u
                hit=bvh.ray_cast(Vector((x,-.35,z)),Vector((0,1,0)),.7)[0]
                if hit is None:raise RuntimeError('Hair rail missed sculpted head '+str((x,z)))
                # Deliberate broader crests along the sweep. The two skins
                # form a closed, thin wedge with no intersecting clumps.
                wave=.5+.5*math.cos((x+.65*(z-1.71))*87)
                relief=.0045+.0065*wave*math.sin(math.pi*u)
                if side:relief=.0008
                p.append(Vector((x,hit.y-relief,z)))
    half=columns*stride
    def add(face,slot):
        f.append(tuple(face));slots.append(slot)
    for i in range(columns-1):
        for k in range(rows):
            a=i*stride+k;b=a+stride;c=a+1;d=b+1
            x=sum(p[j].x for j in (a,b,c,d))/4
            z=sum(p[j].z for j in (a,b,c,d))/4
            wave=math.cos((x+.65*(z-1.71))*87)
            slot=2 if wave>.65 else 1 if wave<-.7 else 0
            add((a,b,d,c),slot)
            add((half+c,half+d,half+b,half+a),0)
    rim=list(range(0,half,stride))+list(range((columns-1)*stride+1,half))+list(range(half-stride-1,-1,-stride))+list(range(rows-1,0,-1))
    for a,b in zip(rim,rim[1:]+rim[:1]):add((a,half+a,half+b,b),1)
    obj=mesh_object('SERA_Fringe_AuthoredRails',p,f,[{head_name:1} for _ in p],armature,
        [palette['hair'],palette['hairShade'],palette['hairHighlight']],slots)
    obj['hairTopology']='SERA_SWEPT_RAILS_V1'
    obj['railColumns']=columns
    obj['railRows']=rows+1
    # Validate that the closed mesh has exactly two incident faces per edge.
    from collections import Counter
    edges=Counter(tuple(sorted((face[j],face[(j+1)%len(face)]))) for face in f for j in range(len(face)))
    if any(n!=2 for n in edges.values()):raise RuntimeError('Fringe is not a closed rail shell')
    return obj,dict(vertices=len(p),quads=len(f),rails=columns,closed=True)
