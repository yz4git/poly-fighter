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
