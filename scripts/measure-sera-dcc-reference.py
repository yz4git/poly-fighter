#!/usr/bin/env python3
"""Reproducible reference comparison: uniform height registration, no aspect stretching.
The reference is the original annotated four-view image, not a generated target.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw

VIEWS=('front','three-quarter','side','back')
def masks(a):
    a=np.asarray(a.convert('RGB'),dtype=np.int16)
    r,g,b=a.transpose(2,0,1)
    return (r>65)&(r-g>10)&(g-b>3),(b>65)&(b-r>20)&(b-g>12)

def front_metrics(image,anchor,fg=None):
    skin,blue=masks(image)
    if fg is not None:skin &= fg;blue &= fg
    c,top,bot=(anchor[k] for k in ('centerX','top','bottom'))
    h=bot-top
    y=round(bot-.65*h)
    widths=[]
    for yy in range(y-2,y+3):
        xs=np.flatnonzero(skin[yy,max(0,round(c-.12*h)):round(c+.12*h)])
        if len(xs):widths.append((xs.max()-xs.min()+1)/h)
    if len(widths)<3:raise ValueError('Insufficient waist skin samples')
    def region(lo,hi):
        ys=np.arange(round(bot-hi*h),round(bot-lo*h))
        cover=blue[ys,round(c-.06*h):round(c+.06*h)].mean(axis=1)
        ix=ys[cover>.25]
        if not len(ix):raise ValueError('Blue garment region not detected')
        return (bot-ix.min())/h,(bot-ix.max())/h
    return {'waistWidthOverHeight':float(np.median(widths)),
            'beltTopHeight':float(region(.52,.67)[0]),
            'apronVisibleBottomHeight':float(region(.30,.58)[1])}

def normalize(mask,anchor):
    # Map to a fixed 800 px height; one scale on both axes, center/floor
    # translation only. Do not normalize the head and hair separately.
    h=anchor['bottom']-anchor['top']
    scale=800/h
    ox=400-anchor['centerX']*scale;oy=820-anchor['bottom']*scale
    im=Image.fromarray(mask.astype(np.uint8)*255)
    return np.asarray(im.transform((800,850),Image.Transform.AFFINE,
        (1/scale,0,-ox/scale,0,1/scale,-oy/scale),
        resample=Image.Resampling.NEAREST))>127

def iou(a,b):
    u=np.count_nonzero(a|b)
    return float(np.count_nonzero(a&b)/u) if u else None

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--reference',required=True,type=Path)
    p.add_argument('--output-dir',required=True,type=Path)
    p.add_argument('--baseline-front',type=Path)
    a=p.parse_args()
    repo=Path(__file__).resolve().parents[1]
    spec=json.loads((repo/'tools/blender/sera_dcc_reference_measurements.json').read_text())
    raw=a.reference.read_bytes()
    sha=hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()
    if sha!=spec['referenceGitBlob']:raise ValueError('Reference image has changed; annotation must be renewed')
    ref=Image.open(a.reference).convert('RGB')
    if list(ref.size)!=spec['referenceImageSize']:raise ValueError('Reference size changed')
    contours=json.loads((repo/'tools/blender/sera_dcc_reference_contours.json').read_text())
    assert contours['referenceGitBlob']==sha
    assert contours['threshold']==.90
    target=front_metrics(ref,spec['referenceFront'])
    for k,v in target.items():
        if abs(v-spec['referenceMetrics'][k])>1e-8:raise ValueError('Stored reference measurement mismatch: '+k)
    if a.baseline_front:
        baseline=front_metrics(Image.open(a.baseline_front),spec['baselineFront'])
        for k,v in baseline.items():
            if abs(v-spec['baselineMetrics'][k])>1e-8:raise ValueError('Stored V6 measurement mismatch: '+k)
    # Existing segmentation is used only for diagnostic silhouette overlap.
    # Dark reference hair/cloth may be undersegmented; color masks are also
    # reported independently and no composite "percent match" is invented.
    module=importlib.util.spec_from_file_location('reference_segment',repo/'scripts/prepare-sera-reference-objective.py')
    seg=importlib.util.module_from_spec(module);module.loader.exec_module(seg)
    reports={}
    strict={}
    measured=None
    for view in VIEWS:
        rgba=Image.open(a.output_dir/f'sera-dcc-metric-{view}.png').convert('RGBA')
        fg=np.asarray(rgba)[...,3]>127
        ys,xs=np.nonzero(fg)
        if not len(xs):raise ValueError('Empty candidate silhouette '+view)
        anchor={'top':int(ys.min()),'bottom':int(ys.max()),'centerX':rgba.width/2}
        ref_anchor=spec['referenceViews'][view]
        crop=ref.crop(tuple(ref_anchor['crop']))
        ref_skin,ref_blue=masks(crop)
        ref_fg,_,_=seg.segment_panel(crop)
        crop_anchor={k:ref_anchor[k]-ref_anchor['crop'][0 if k=='centerX' else 1] for k in ('centerX','top','bottom')}
        gen_skin,gen_blue=masks(rgba);gen_skin &= fg;gen_blue &= fg
        rmask=normalize(ref_fg,crop_anchor);gmask=normalize(fg,anchor)
        rs=normalize(ref_skin,crop_anchor);gs=normalize(gen_skin,anchor)
        rb=normalize(ref_blue,crop_anchor);gb=normalize(gen_blue,anchor)
        # Diagnostic overlay: yellow=intersection, cyan=reference only,
        # magenta=candidate only. No per-view width stretching.
        overlay=np.zeros((850,800,3),dtype=np.uint8)+24
        overlay[rmask&~gmask]=(50,210,230);overlay[gmask&~rmask]=(220,65,190);overlay[rmask&gmask]=(230,210,70)
        Image.fromarray(overlay).save(a.output_dir/f'sera-dcc-overlap-{view}.png')
        reports[view]={'silhouetteIoUDiagnostic':iou(rmask,gmask),'skinColorIoU':iou(rs,gs),
                       'blueColorIoU':iou(rb,gb),'candidateAnchor':anchor}
        # Independent, frozen manually annotated masks. Keep original
        # segmentation IoU above, so historical numbers remain comparable.
        labels=np.asarray(Image.open(a.output_dir/f'sera-dcc-head-labels-{view}.png').convert('RGBA'))
        assert labels.shape[:2]==fg.shape
        semantic={'silhouette':fg,
                  'face':(labels[...,0]>200)&(labels[...,1]<55)&(labels[...,3]>127),
                  'hair':(labels[...,1]>200)&(labels[...,0]<55)&(labels[...,3]>127)}
        strict[view]={}
        ref_preview=np.asarray(crop).copy()
        for region,poly in contours['views'][view].items():
            if region not in semantic:continue
            mask=Image.new('L',crop.size,0)
            ImageDraw.Draw(mask).polygon([(x-ref_anchor['crop'][0],y-ref_anchor['crop'][1]) for x,y in poly],fill=255)
            source_mask=np.asarray(mask)>127
            expected=normalize(source_mask,crop_anchor)
            actual=normalize(semantic[region],anchor)
            score=iou(expected,actual)
            strict[view][region]={'IoU':score,'passed':score is not None and score>=contours['threshold']}
            canvas=np.zeros((850,800,3),dtype=np.uint8)+24
            canvas[expected&~actual]=(50,210,230)
            canvas[actual&~expected]=(220,65,190)
            canvas[expected&actual]=(230,210,70)
            Image.fromarray(canvas).save(a.output_dir/f'sera-dcc-gate-{view}-{region}.png')
            if region=='silhouette':
                ref_preview[source_mask]=(ref_preview[source_mask]*.7+np.array([50,210,230])*.3).astype(np.uint8)
        Image.fromarray(ref_preview).save(a.output_dir/f'sera-dcc-annotated-{view}.png')
        if view=='front':measured=front_metrics(rgba,anchor,fg)
    metrics={}
    for k,value in measured.items():
        ref_value=target[k];baseline=spec['baselineMetrics'][k]
        err=abs(value-ref_value);prior=abs(baseline-ref_value)
        metrics[k]={'target':ref_value,'v6':baseline,'candidate':value,'absoluteError':err,
                    'baselineAbsoluteError':prior,'improved':err<prior,
                    'withinTolerance':err<=spec['tolerance'][k]}
    required=[(view,region) for view in VIEWS for region in ('silhouette','hair')]+[(view,'face') for view in VIEWS if view!='back']
    assert all(region in strict[view] for view,region in required), 'Missing region gate'
    gate_pass=all(strict[view][region]['passed'] for view,region in required) and all(v['withinTolerance'] for v in metrics.values())
    report={'referenceBlob':sha,'method':'uniform height registration; diagnostic image segmentation',
            'frontMetrics':metrics,'views':reports,
            'allFrontMetricsWithinTolerance':all(v['withinTolerance'] for v in metrics.values()),
            'qualityGate':{'threshold':.90,'passed':gate_pass,'method':contours['method'],'views':strict,'requiredRegionCount':len(required),'minimumIoU':min(strict[v][r]['IoU'] or 0 for v,r in required)},
            'limitations':spec['limitations']}
    (a.output_dir/'sera-dcc-reference-metrics.json').write_text(json.dumps(report,indent=2)+'\n')
    print('SERA_REFERENCE_METRICS',json.dumps(report))
if __name__=='__main__':main()
