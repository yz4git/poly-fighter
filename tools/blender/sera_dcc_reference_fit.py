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
