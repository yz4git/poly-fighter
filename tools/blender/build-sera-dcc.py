"""SERA source-asset candidate. Run with Blender, never in the game loop."""
import argparse
import json
import math
import os
import sys
from collections import defaultdict

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(__file__))
from sera_blender_helpers import clean_scene, setup_scene, point_at, save_version
from sera_neutral_pose import apply as neutral_pose

def smooth(x, a, b):
    t = max(0., min(1., (x-a)/(b-a)))
    return t*t*(3.-2.*t)

def mat(name, hexcode, rough=.75, metal=0.):
    def linear(c):
        c = c / 255.
        return c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4
    rgb = tuple(linear((hexcode >> s) & 255) for s in (16,8,0)) + (1.,)
    m = bpy.data.materials.new(name)
    m.diffuse_color = rgb
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = rgb
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    return m

def args():
    p = argparse.ArgumentParser()
    p.add_argument('--source', required=True)
    p.add_argument('--output-dir', required=True)
    return p.parse_args(sys.argv[sys.argv.index('--')+1:])

def mesh_object(name, points, faces, weights, armature, materials, slots=None, uv=None):
    mesh = bpy.data.meshes.new(name+'Mesh')
    mesh.from_pydata(points, [], faces)
    mesh.update(calc_edges=True)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        mesh.materials.append(m)
    for i,p in enumerate(mesh.polygons):
        p.material_index = slots[i] if slots else 0
        p.use_smooth = False
    if uv:
        layer = mesh.uv_layers.new(name='UVMap')
        for poly,coords in zip(mesh.polygons,uv):
            for li,co in zip(poly.loop_indices,coords):
                layer.data[li].uv = co
    groups = {}
    for i,ws in enumerate(weights):
        total = sum(ws.values())
        if total <= 1e-7:
            raise RuntimeError(name+' unweighted vertex '+str(i))
        for n,w in ws.items():
            if w <= 0: continue
            if n not in armature.data.bones:
                raise RuntimeError('Unknown bone '+n)
            if n not in groups:
                groups[n] = obj.vertex_groups.new(name=n)
            groups[n].add([i],w/total,'REPLACE')
    modifier = obj.modifiers.new('SERA native rig','ARMATURE')
    modifier.object = armature
    return obj

def source_weights(body, i):
    ws = {body.vertex_groups[g.group].name:g.weight for g in body.data.vertices[i].groups if g.weight>1e-7}
    return ws

def sum_prefix(ws, *prefix):
    return sum(w for n,w in ws.items() if n.lower().startswith(prefix))

def make_body(body, armature, palette):
    # Work in imported glTF rest coordinates (Blender Z up, front -Y).
    points = [body.matrix_world @ v.co for v in body.data.vertices]
    weights = [source_weights(body,i) for i in range(len(points))]
    head_name = next(n for n in armature.data.bones.keys() if n.lower()=='head')
    head = [p for p,w in zip(points,weights) if w.get(head_name,0)>.65]
    low,high = min(p.z for p in head),max(p.z for p in head)
    for i,p in enumerate(points):
        h = (p.z-low)/max(.001,high-low)
        w = smooth(weights[i].get(head_name,0),.65,.95)
        # Sculpt anatomical lower face, cheek and nose on the source mesh.
        lateral = smooth(abs(p.x),.025,.068)
        jaw = smooth(h,.08,.20)*(1-smooth(h,.36,.49))
        p.x *= 1-.13*lateral*jaw*w
        front = smooth(-p.y,.045,.09)
        nose = smooth(h,.27,.32)*(1-smooth(h,.38,.44))*(1-smooth(abs(p.x),.009,.026))
        p.y += .0045*front*nose*w
    body.data.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in body.data.loop_triangles]
    source_uv=body.data.uv_layers.active
    buckets=defaultdict(list)
    for t in body.data.loop_triangles:
        ids=tuple(t.vertices)
        c=sum((points[i] for i in ids),Vector((0,0,0)))/3
        x,y,z=abs(c.x),c.y,c.z
        arm=sum(sum_prefix(weights[i],'upperarm','lowerarm','hand','thumb','index','middle','ring','pinky') for i in ids)/3
        thigh=sum(sum_prefix(weights[i],'thigh') for i in ids)/3
        trunk=sum(sum_prefix(weights[i],'spine','pelvis','clavicle') for i in ids)/3
        part,slot='Skin',0
        if arm>.42:
            if .285<x<.705: part,slot='Gloves',0
        elif thigh>.45:
            if z<.744 or z>.860: part,slot='Boots' if z<.744 else 'Shorts',0
        elif z<.72:
            part,slot='Boots',1 if -y>-.045 and abs(x-.115)<.025 else 0
        elif trunk>.30:
            if 1.225<z<1.495:
                part,slot='Top',0 if -y>-.008 and x<.073+.14*(1.48-z) else 1
            elif 1.018<z<1.070: part,slot='Shorts',1
            elif z<1.018: part,slot='Shorts',0
        uvs=[tuple(source_uv.data[l].uv) for l in t.loops] if source_uv else None
        buckets[part].append((ids,slot,uvs))
    assets=[]
    # Separate fitted garment islands preserve the exact source border and rig.
    # No second hidden skin surface is created under a garment.
    for part,entries in buckets.items():
        used=sorted({i for ids,_,_ in entries for i in ids})
        remap={i:j for j,i in enumerate(used)}
        faces=[tuple(remap[i] for i in ids) for ids,_,_ in entries]
        mats=[palette['skin']] if part=='Skin' else [palette['black'],palette['blue']]
        obj=mesh_object('SERA_'+part,[points[i] for i in used],faces,
            [weights[i] for i in used],armature,mats,[slot for _,slot,_ in entries],
            [uv for _,_,uv in entries] if source_uv else None)
        assets.append(obj)
    # Use the complete, unposed head surface as the hair fitting reference.
    head_triangles=[t for t in tris if min(points[i].z for i in t)>1.50]
    bvh=BVHTree.FromPolygons(points,head_triangles,all_triangles=True)
    bpy.data.objects.remove(body,do_unlink=True)
    return assets,bvh,head_name,low,high

def make_hair(bvh,head_name,low,high,armature,palette):
    center=Vector((0,0,(low+high)*.5))
    points=[]; faces=[]
    sectors,rings=32,10
    # A single continuous fitted shell. A swept asymmetric fringe is its
    # lower front boundary, not another stack of crossing meshes.
    def sample(theta,angle,t):
        direction=Vector((math.sin(theta)*math.sin(angle),-math.sin(theta)*math.cos(angle),math.cos(theta)))
        hit=bvh.ray_cast(center+direction*.35,-direction,.70)[0]
        if hit is None: raise RuntimeError('Scalp fitting ray missed: '+str((theta,angle)))
        ridge=.0045+.0035*(.5+.5*math.cos(angle*7+theta*5))*math.sin(math.pi*t)
        return hit+direction*ridge
    points.append(sample(0,0,0))
    for row in range(1,rings+1):
        t=row/rings
        for i in range(sectors):
            a=2*math.pi*i/sectors
            front=max(0.,math.cos(a))
            # Sweep from crown into a pointed diagonal fringe and temple.
            end=math.radians(111-39*front+8*front*math.sin(a*3+.5))
            points.append(sample(end*t,a,t))
    for i in range(sectors):
        faces.append((0,1+i,1+(i+1)%sectors))
    for j in range(rings-1):
        for i in range(sectors):
            a=1+j*sectors+i;b=1+j*sectors+(i+1)%sectors
            c=a+sectors;d=b+sectors
            faces.extend(((a,c,b),(b,c,d)))
    scalp=mesh_object('SERA_ScalpAndFringe',points,faces,[{head_name:1} for _ in points],armature,[palette['hair']])
    # Continuous swept elliptical ponytail; all rings share one topology.
    guide=[((0,.067,high+.013),.022,.022),((0,.095,high+.030),.034,.027),
           ((.003,.132,high-.018),.037,.030),((.005,.157,high-.080),.034,.027),
           ((.008,.170,high-.150),.030,.024),((.009,.174,high-.220),.023,.019),
           ((.005,.155,high-.285),.013,.012),((0,.137,high-.322),.002,.003)]
    p=[];f=[];n=10
    for j,(loc,rx,ry) in enumerate(guide):
        c=Vector(loc)
        tangent=Vector(guide[min(j+1,len(guide)-1)][0])-Vector(guide[max(0,j-1)][0])
        tangent.normalize(); u=Vector((1,0,0));v=tangent.cross(u).normalized();u=v.cross(tangent).normalized()
        for k in range(n):
            a=k*2*math.pi/n
            p.append(c+u*(rx*math.cos(a))+v*(ry*math.sin(a)))
    for j in range(len(guide)-1):
        for k in range(n):
            a=j*n+k;b=j*n+(k+1)%n;c=a+n;d=b+n
            f.extend(((a,b,c),(b,d,c)))
    f.extend((tuple(reversed(range(n))),tuple(range((len(guide)-1)*n,len(guide)*n))))
    pony=mesh_object('SERA_Ponytail',p,f,[{head_name:1} for _ in p],armature,[palette['hair']])
    return [scalp,pony]

def make_accessories(armature,palette,head_name,high):
    names={b.name.lower():b.name for b in armature.data.bones}
    def bone(n):return names[n]
    result=[]
    # Shared pattern coordinates from the supplied turnaround / raw GLB.
    for sign in [-1,1]:
        thigh=bone('thigh_l' if sign>0 else 'thigh_r')
        for rear in [False,True]:
            rows=[(1.065,.006,.137,[.105,.101,.075],[-.148,-.147,-.125],0),
                  (1.015,.009,.154,[.104,.100,.084],[-.172,-.176,-.146],.35),
                  (.920,.013,.150,[.098,.108,.098],[-.179,-.178,-.150],.94),
                  (.810,.017,.143,[.087,.108,.102],[-.116,-.130,-.130],1),
                  (.680,.022,.138,[.067,.080,.079],[-.110,-.128,-.128],1)]
            p=[];w=[];f=[]
            for j,(z,inside,outside,front,back,blend) in enumerate(rows):
                for k in range(3):
                    p.append((sign*(inside+(outside-inside)*k/2),-(back if rear else front)[k],z+(.055 if j==4 and k==2 else 0)))
                    w.append({bone('pelvis'):1-blend,thigh:blend})
            for j in range(4):
                for k in range(2):
                    a=j*3+k;b=a+1;c=a+3;d=c+1
                    f.extend(((a,c,b),(b,c,d)) if (sign>0)!=rear else ((a,b,c),(b,d,c)))
            result.append(mesh_object('SERA_Apron_%s_%s'%('Back' if rear else 'Front',sign),p,f,w,armature,[palette['blue']]))
    # Standing open-front collar, rigged along chest and neck.
    p=[];w=[];f=[];n=16
    for j in range(2):
        for i in range(n+1):
            a=(.25+1.5*i/n)*math.pi
            p.append((math.sin(a)*(.073 if j else .090),.043-math.cos(a)*(.066 if j else .087),1.548-.025*max(0,math.cos(a)) if j else 1.469))
            w.append({bone('spine_03'):.18 if j else .86,bone('neck_01'):.82 if j else .14})
    for i in range(n):f.extend(((i,i+n+1,i+1),(i+1,i+n+1,i+n+2)))
    result.append(mesh_object('SERA_StandingCollar',p,f,w,armature,[palette['blue']]))
    for sign in [-1,1]:
        forearm=bone('lowerarm_l' if sign>0 else 'lowerarm_r')
        p=[(sign*x,-y,z) for x,z,y in [( .414,1.417,.007),(.468,1.465,.009),(.603,1.451,.010),(.629,1.419,.009),(.556,1.384,.006),(.515,1.423,.032)]]
        f=[(i,(i+1)%5,5) for i in range(5)]
        result.append(mesh_object('SERA_ForearmGuard_'+str(sign),p,f,[{forearm:1} for _ in p],armature,[palette['steel']]))
    # Blue band at the high tie, a separate ring with native head weights.
    p=[];f=[];n=16
    for row in range(2):
        for i in range(n):
            a=2*math.pi*i/n
            p.append((.027*math.cos(a),.087+.021*math.sin(a),high+.008+row*.012))
    for i in range(n):f.append((i,(i+1)%n,(i+1)%n+n,i+n))
    result.append(mesh_object('SERA_HairTie',p,f,[{head_name:1} for _ in p],armature,[palette['blue']]))
    return result

def recalc(obj):
    import bmesh
    bm=bmesh.new();bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(obj.data);bm.free();obj.data.update()

def report_asset(objects,armature):
    import bmesh
    out=[]
    for obj in objects:
        obj.data.calc_loop_triangles()
        bm=bmesh.new();bm.from_mesh(obj.data)
        degenerate=sum(f.calc_area()<1e-10 for f in bm.faces)
        boundaries=sum(e.is_boundary for e in bm.edges)
        nonmanifold=sum(len(e.link_faces)>2 for e in bm.edges)
        bm.free()
        invalid=sum(not all(math.isfinite(v) for v in p.co) for p in obj.data.vertices)
        unweighted=sum(sum(g.weight for g in p.groups)<.999 or sum(g.weight for g in p.groups)>1.001 for p in obj.data.vertices)
        out.append(dict(name=obj.name,vertices=len(obj.data.vertices),triangles=len(obj.data.loop_triangles),boundaryEdges=boundaries,
            nonmanifoldEdges=nonmanifold,degenerateFaces=degenerate,invalidVertices=invalid,invalidWeights=unweighted,uvLayers=len(obj.data.uv_layers)))
    return {'candidate':'SERA_DCC_V1','approval':'candidate_not_reviewed','source':'Quaternius UBC Superhero Female','sourceLicense':'CC0-1.0',
        'reference':'public/reference/female-turnaround.jpeg','heightTargetMeters':1.68,'triangleTarget':11500,
        'vertices':sum(a['vertices'] for a in out),'triangles':sum(a['triangles'] for a in out),'bones':len(armature.data.bones),'objects':out}

def main():
    a=args();out=os.path.abspath(a.output_dir);os.makedirs(out,exist_ok=True)
    clean_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(a.source))
    imported=list(bpy.context.scene.objects)
    armature=next(o for o in imported if o.type=='ARMATURE')
    body=next(o for o in imported if o.type=='MESH' and 'superhero_female' in o.name.lower())
    armature.animation_data_clear()
    for b in armature.pose.bones:b.matrix_basis.identity()
    bpy.context.view_layer.update()
    palette={name:mat('SERA_'+name,code,r,m) for name,code,r,m in [
        ('skin',0xd6a086,.66,0),('blue',0x2044c6,.73,0),('black',0x202127,.82,0),
        ('steel',0xc6cbd7,.39,.48),('hair',0x292321,.86,0),('eye',0xddd6ce,.38,0),('iris',0x624331,.35,0),('pupil',0x0b0908,.35,0)]}
    body_parts,bvh,head_name,low,high=make_body(body,armature,palette)
    face=[]
    for o in list(bpy.context.scene.objects):
        if o.type!='MESH' or o in body_parts:continue
        name=o.name.lower()
        if 'eye' not in name and 'brow' not in name:continue
        o.data.materials.clear()
        if 'brow' in name:o.data.materials.append(palette['hair'])
        else:
            for k in ['eye','iris','pupil']:o.data.materials.append(palette[k])
            coords=[o.matrix_world@v.co for v in o.data.vertices]
            for sign in [-1,1]:
                pts=[p for p in coords if p.x*sign>0]
                if not pts:continue
                cx=(min(p.x for p in pts)+max(p.x for p in pts))/2
                cz=(min(p.z for p in pts)+max(p.z for p in pts))/2
                width=max(p.x for p in pts)-min(p.x for p in pts)
                front=min(p.y for p in pts);depth=max(p.y for p in pts)-front
                for poly in o.data.polygons:
                    c=sum((coords[i] for i in poly.vertices),Vector((0,0,0)))/len(poly.vertices)
                    if c.x*sign<=0:continue
                    rad=math.hypot(c.x-cx,c.z-cz)/max(.001,width*.25)
                    poly.material_index=(2 if rad<.50 else 1 if rad<1.1 else 0) if c.y<front+depth*.35 else 0
        for p in o.data.polygons:p.use_smooth=True
        face.append(o)
    assets=body_parts+face+make_hair(bvh,head_name,low,high,armature,palette)+make_accessories(armature,palette,head_name,high)
    for obj in assets:
        if obj not in face:recalc(obj)
    # Apply one shared normalization root; preserve the native armature bind.
    pts=[o.matrix_world@v.co for o in body_parts for v in o.data.vertices]
    floor=min(p.z for p in pts);crown=max(p.z for p in pts)
    scale=1.68/(crown-floor)
    root=bpy.data.objects.new('SERA_Normalized',None);bpy.context.collection.objects.link(root)
    for o in list(bpy.context.scene.objects):
        if o==root or o.parent is not None:continue
        matrix=o.matrix_world.copy();o.parent=root;o.matrix_world=matrix
    root.scale=(scale,)*3;root.location.z=-floor*scale
    bpy.context.view_layer.update()
    report=report_asset(assets,armature)
    with open(os.path.join(out,'sera-dcc-report.json'),'w') as f:json.dump(report,f,indent=2)
    if any(a['invalidVertices'] or a['invalidWeights'] or a['nonmanifoldEdges'] for a in report['objects']):
        raise RuntimeError('DCC geometry or skin gate failed; inspect report')
    bpy.ops.object.select_all(action='DESELECT')
    for obj in [root,armature]+assets:obj.select_set(True)
    bpy.context.view_layer.objects.active=armature
    bpy.ops.export_scene.gltf(filepath=os.path.join(out,'sera-dcc.glb'),export_format='GLB',use_selection=True,
        export_skins=True,export_animations=False,export_cameras=False,export_lights=False,export_yup=True)
    # Save editable rest-pose source before adding audit-only constraints.
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out,'sera-dcc.blend'))
    cam=setup_scene()
    neutral_pose(armature)
    scene=bpy.context.scene
    scene.render.resolution_x=720;scene.render.resolution_y=1024
    cam.data.type='ORTHO';cam.data.ortho_scale=2.03
    for name,loc in [('front',(0,-4,.88)),('three-quarter',(2.83,-2.83,.88)),('side',(4,0,.88)),('back',(0,4,.88))]:
        cam.location=loc;point_at(cam,(0,0,.88));scene.render.filepath=os.path.join(out,'sera-dcc-'+name+'.png');bpy.ops.render.render(write_still=True)
    cam.data.ortho_scale=.48
    for name,loc in [('face',(0,-4,1.56)),('face-side',(4,0,1.56))]:
        cam.location=loc;point_at(cam,(0,0,1.56));scene.render.filepath=os.path.join(out,'sera-dcc-'+name+'.png');bpy.ops.render.render(write_still=True)
    save_version(out)
    print('SERA_DCC_CANDIDATE',json.dumps({k:v for k,v in report.items() if k!='objects'}))
if __name__=='__main__':main()
