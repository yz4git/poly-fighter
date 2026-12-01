"""Reference-measured native SERA geometry corrections.

All target and baseline ratios come from the same source image and the V6
Blender front render. A correction is a bounded proposal, not a claim that
the next render matches. The image audit independently remeasures it.
"""
import json
import math
from pathlib import Path

MEASUREMENTS=json.loads(Path(__file__).with_name('sera_dcc_reference_measurements.json').read_text())
TARGET=MEASUREMENTS['referenceMetrics']
BASE=MEASUREMENTS['baselineMetrics']
POLICY=MEASUREMENTS['fitPolicy']

def clamp(v,lo,hi):
    return max(lo,min(hi,v))

def smooth(v,a,b):
    t=clamp((v-a)/(b-a),0.,1.)
    return t*t*(3.-2.*t)

WAIST_SCALE=clamp(TARGET['waistWidthOverHeight']/BASE['waistWidthOverHeight'],
                  1.-POLICY['maxWaistReduction'],1.0)
BELT_SHIFT=clamp((TARGET['beltTopHeight']-BASE['beltTopHeight'])*POLICY['nativeOverallHeightEstimate'],
                 -POLICY['maxGarmentShiftNative'],POLICY['maxGarmentShiftNative'])
APRON_HEM_SHIFT=clamp((TARGET['apronVisibleBottomHeight']-BASE['apronVisibleBottomHeight'])*POLICY['nativeOverallHeightEstimate'],
                 -POLICY['maxGarmentShiftNative'],POLICY['maxGarmentShiftNative'])

def waist_x(x,z):
    influence=smooth(z,1.04,1.15)*(1.-smooth(z,1.18,1.25))
    return x*(1.-(1.-WAIST_SCALE)*influence)

def apron_z(z):
    t=clamp((z-.68)/(1.065-.68),0.,1.)
    return z+APRON_HEM_SHIFT+(BELT_SHIFT-APRON_HEM_SHIFT)*t

def describe():
    return {'method':'bounded correction from measured V6 ratios',
            'waistScale':WAIST_SCALE,'beltShiftNative':BELT_SHIFT,
            'apronHemShiftNative':APRON_HEM_SHIFT,
            'reference':TARGET,'baseline':BASE,
            'verified':False}


def fit_audit_stance(armature,root,assets):
    """Pose-only registration. Never edit the exported rest skeleton."""
    import bpy
    from mathutils import Vector, Matrix
    def bounds():
        deps=bpy.context.evaluated_depsgraph_get()
        pts=[o.evaluated_get(deps).matrix_world@Vector(corner)
             for o in assets for corner in o.evaluated_get(deps).bound_box]
        return min(p.z for p in pts),max(p.z for p in pts)
    floor,top=bounds()
    target=POLICY['referenceStanceFootSeparationOverHeight']*(top-floor)
    inv=armature.matrix_world.to_3x3().inverted()
    center=sum((armature.matrix_world@armature.pose.bones['foot_'+side].head).x for side in ('l','r'))/2
    before=abs((armature.matrix_world@armature.pose.bones['foot_l'].head).x-(armature.matrix_world@armature.pose.bones['foot_r'].head).x)
    for side,sign in [('l',1),('r',-1)]:
        thigh=armature.pose.bones['thigh_'+side]
        foot=armature.pose.bones['foot_'+side]
        foot_orientation=foot.matrix.to_3x3().copy()
        pivot=thigh.head.copy()
        world_pivot=armature.matrix_world@pivot
        delta_world=armature.matrix_world.to_3x3()@(foot.head-pivot)
        desired_x=clamp(center+sign*target/2-world_pivot.x,-delta_world.length*.55,delta_world.length*.55)
        desired=Vector((desired_x,delta_world.y,-math.sqrt(max(1e-7,delta_world.length_squared-desired_x**2-delta_world.y**2))))
        rotation=(foot.head-pivot).normalized().rotation_difference((inv@desired).normalized())
        thigh.matrix=Matrix.Translation(pivot)@rotation.to_matrix().to_4x4()@Matrix.Translation(-pivot)@thigh.matrix
        bpy.context.view_layer.update()
        # Preserve the original foot orientation and keep its new joint position.
        foot.matrix=Matrix.Translation(foot.head.copy())@foot_orientation.to_4x4()
        bpy.context.view_layer.update()
    floor,top=bounds()
    root.location.z-=floor
    bpy.context.view_layer.update()
    floor,top=bounds()
    after=abs((armature.matrix_world@armature.pose.bones['foot_l'].head).x-(armature.matrix_world@armature.pose.bones['foot_r'].head).x)
    return {'poseOnly':True,'targetAnkleSeparationMeters':target,'beforeMeters':before,'afterMeters':after,
            'afterOverHeight':after/(top-floor),'floorMeters':floor}


def fit_audit_arms(armature,assets):
    """Match visible reference wrist span, while keeping the rest rig unchanged.
    Front reference wrist centers: x=69,314; height=758 pixels.
    """
    import bpy
    from mathutils import Matrix
    deps=bpy.context.evaluated_depsgraph_get()
    from mathutils import Vector
    pts=[o.evaluated_get(deps).matrix_world@Vector(c)
         for o in assets for c in o.evaluated_get(deps).bound_box]
    height=max(p.z for p in pts)-min(p.z for p in pts)
    target=(314-69)/758*height
    def span():
        return abs((armature.matrix_world@armature.pose.bones['hand_l'].head).x-
                   (armature.matrix_world@armature.pose.bones['hand_r'].head).x)
    before=span()
    center=sum((armature.matrix_world@armature.pose.bones['hand_'+side].head).x for side in ('l','r'))/2
    inv=armature.matrix_world.to_3x3().inverted()
    for side,sign in [('l',1),('r',-1)]:
        upper=armature.pose.bones['upperarm_'+side]
        hand=armature.pose.bones['hand_'+side]
        pivot=upper.head.copy()
        world_pivot=armature.matrix_world@pivot
        delta=armature.matrix_world.to_3x3()@(hand.head-pivot)
        dx=clamp(center+sign*target/2-world_pivot.x,-delta.length*.65,delta.length*.65)
        desired=Vector((dx,delta.y,-math.sqrt(max(1e-8,delta.length_squared-dx*dx-delta.y*delta.y))))
        rotation=(hand.head-pivot).normalized().rotation_difference((inv@desired).normalized())
        upper.matrix=Matrix.Translation(pivot)@rotation.to_matrix().to_4x4()@Matrix.Translation(-pivot)@upper.matrix
        bpy.context.view_layer.update()
    return {'poseOnly':True,'targetWristSpanMeters':target,'beforeMeters':before,
            'afterMeters':span(),'afterOverHeight':span()/height}

def fit_apron_clearance(body_parts,assets):
    """Conform apron vertices to the actual cut native body, after waist and
    belt height corrections. Keep original skin weights and outward fold."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    points=[];tris=[]
    for body in body_parts:
        start=len(points)
        points.extend(body.matrix_world@v.co for v in body.data.vertices)
        body.data.calc_loop_triangles()
        tris.extend(tuple(start+i for i in t.vertices) for t in body.data.loop_triangles)
    bvh=BVHTree.FromPolygons(points,tris,all_triangles=True)
    stats={}
    for obj in assets:
        if not obj.name.startswith('SERA_Apron_'):continue
        rear='Back' in obj.name
        sign=1 if rear else -1
        inv=obj.matrix_world.inverted()
        changed=0;max_shift=0.
        for v in obj.data.vertices:
            p=obj.matrix_world@v.co
            hit=bvh.ray_cast(Vector((p.x,.45*sign,p.z)),Vector((0,-sign,0)),.90)[0]
            if hit is None:continue
            clearance=.014 if rear else .010
            shift=max(0.,sign*(hit.y-p.y)+clearance)
            if shift>0:
                p.y+=sign*shift
                v.co=inv@p
                changed+=1;max_shift=max(max_shift,shift)
        obj.data.update()
        stats[obj.name]={'changedVertices':changed,'maximumShiftNative':max_shift}
    return stats


def render_head_labels(scene,assets,output):
    """Render visible face and hair IDs with real geometry/depth, not RGB
    lighting thresholds. Call with the same camera and alpha as metric view."""
    import bpy
    mats={}
    for key,color in [('other',(0,0,0,1)),('face',(1,0,0,1)),('hair',(0,1,0,1))]:
        m=bpy.data.materials.new('SERA_Metric_'+key);m.use_nodes=True
        nodes=m.node_tree.nodes;nodes.clear()
        emission=nodes.new('ShaderNodeEmission');emission.inputs['Color'].default_value=color
        out=nodes.new('ShaderNodeOutputMaterial');m.node_tree.links.new(emission.outputs[0],out.inputs['Surface'])
        mats[key]=m
    stored=[]
    old_exp=scene.view_settings.exposure
    old_view=scene.view_settings.view_transform
    old_look=scene.view_settings.look
    try:
        scene.view_settings.view_transform='Standard'
        scene.view_settings.look='None'
        scene.view_settings.exposure=0
        for obj in assets:
            mesh=obj.data
            original=list(mesh.materials);slots=[p.material_index for p in mesh.polygons]
            stored.append((mesh,original,slots))
            mesh.materials.clear()
            for key in ('other','face','hair'):mesh.materials.append(mats[key])
            name=obj.name.lower()
            hair=any(t in name for t in ('scalp','fringe','ponytail','hairtie'))
            face='eyes' in name or 'brow' in name
            for p in mesh.polygons:
                # Body objects authored in native coordinates, before root
                # normalization. Exclude the neck and exposed torso.
                head_skin='skin_retopo' in name and sum(mesh.vertices[i].co.z for i in p.vertices)/len(p.vertices)>1.553
                p.material_index=2 if hair else 1 if face or head_skin else 0
        scene.render.filepath=output
        bpy.ops.render.render(write_still=True)
    finally:
        for mesh,original,slots in stored:
            mesh.materials.clear()
            for m in original:mesh.materials.append(m)
            for p,slot in zip(mesh.polygons,slots):p.material_index=slot
        scene.view_settings.view_transform=old_view
        scene.view_settings.look=old_look
        scene.view_settings.exposure=old_exp
        for m in mats.values():bpy.data.materials.remove(m)
