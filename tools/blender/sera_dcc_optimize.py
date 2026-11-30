"""Offline, guarded simplification and shading for the native SERA asset."""
import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def weights(obj,v):
    return {obj.vertex_groups[g.group].name:g.weight for g in v.groups if g.weight>1e-6}

def surface(obj):
    p=[obj.matrix_world@v.co for v in obj.data.vertices]
    obj.data.calc_loop_triangles()
    t=[tuple(f.vertices) for f in obj.data.loop_triangles]
    return p,t,BVHTree.FromPolygons(p,t,all_triangles=True)

def weld_identical(obj):
    """Only merge rest positions with identical skinning. UVs are loop data."""
    bm=bmesh.new();bm.from_mesh(obj.data)
    bm.verts.ensure_lookup_table()
    seen={};target={}
    for v in bm.verts:
        ws=weights(obj,obj.data.vertices[v.index])
        key=(tuple(round(x,6) for x in v.co),tuple(sorted((n,round(w,6)) for n,w in ws.items())))
        if key in seen:target[v]=seen[key]
        else:seen[key]=v
    if target:bmesh.ops.weld_verts(bm,targetmap=target)
    bm.to_mesh(obj.data);bm.free();obj.data.update()

def simplify_source(body):
    """Try reductions before the garment cuts, never decimate separate seams.
    Reject large surface displacement or loss of anatomical/rig detail."""
    old,old_tri,old_bvh=surface(body)
    original_weights=[weights(body,v) for v in body.data.vertices]
    attempts=[]
    for ratio in (.60,.72,.84):
        candidate=body.copy();candidate.data=body.data.copy()
        bpy.context.collection.objects.link(candidate)
        for mod in list(candidate.modifiers):candidate.modifiers.remove(mod)
        weld_identical(candidate)
        bpy.ops.object.select_all(action='DESELECT')
        candidate.select_set(True);bpy.context.view_layer.objects.active=candidate
        mod=candidate.modifiers.new('Offline whole-body simplification','DECIMATE')
        mod.decimate_type='COLLAPSE';mod.ratio=ratio;mod.use_collapse_triangulate=True
        bpy.ops.object.modifier_apply(modifier=mod.name)
        p,t,bvh=surface(candidate)
        head_error=0.;body_error=0.;reverse_error=0.;bad_weights=0
        for i,v in enumerate(old):
            nearest=bvh.find_nearest(v)
            d=nearest[3] if nearest[0] is not None else float('inf')
            if original_weights[i].get('Head',0)>.65:head_error=max(head_error,d)
            else:body_error=max(body_error,d)
        for v in p:
            nearest=old_bvh.find_nearest(v)
            reverse_error=max(reverse_error,nearest[3] if nearest[0] is not None else float('inf'))
        for v in candidate.data.vertices:
            if not weights(candidate,v):bad_weights+=1
        ok=(head_error<=.004 and body_error<=.008 and reverse_error<=.008 and not bad_weights and len(t)<len(old_tri))
        attempt=dict(ratio=ratio,triangles=len(t),headMaxError=head_error,bodyMaxError=body_error,
                     reverseMaxError=reverse_error,unweighted=bad_weights,accepted=ok)
        attempts.append(attempt)
        if ok:
            original=body.data
            body.data=candidate.data
            bpy.data.objects.remove(candidate,do_unlink=True)
            if original.users==0:bpy.data.meshes.remove(original)
            return attempts
        data=candidate.data
        bpy.data.objects.remove(candidate,do_unlink=True)
        if data.users==0:bpy.data.meshes.remove(data)
    return attempts

def sculpt_brows(obj):
    p=[obj.matrix_world@v.co for v in obj.data.vertices]
    inv=obj.matrix_world.inverted()
    for i,v in enumerate(obj.data.vertices):
        x,y,z=p[i]
        zs=[q.z for q in p if abs(q.x-x)<.0035 and q.x*x>0]
        if not zs:continue
        mid=(min(zs)+max(zs))*.5
        v.co=inv@Vector((x,y,mid+(z-mid)*.62))
    obj.data.update()

def face_normals(obj):
    """Blend coincident anatomical face normals, leaving clothing flat.
    Use corner normals, so no skin/UV topology is modified."""
    mesh=obj.data;mesh.update()
    groups={}
    p=[obj.matrix_world@v.co for v in mesh.vertices]
    keys=[tuple(round(x,5) for x in v) for v in p]
    for poly in mesh.polygons:
        for i in poly.vertices:
            if p[i].z>1.53:groups.setdefault(keys[i],[]).append(poly.normal.copy()*poly.area)
    result=[]
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            i=mesh.loops[li].vertex_index
            n=poly.normal.copy()
            if p[i].z>1.53 and p[i].y<.045:
                total=Vector((0,0,0))
                for a in groups.get(keys[i],[]):
                    if a.length>1e-12 and a.normalized().dot(n)>.45:total+=a
                if total.length>1e-12:n=n.lerp(total.normalized(),.70).normalized()
            result.append(tuple(n))
        poly.use_smooth=True
    if result:
        mesh.use_auto_smooth=True
        mesh.normals_split_custom_set(result)
