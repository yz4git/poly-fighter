"""Bake a single native glTF eye material in Blender, without polygon-color aliasing."""
import bpy
import numpy as np

def paint_eyes(obj):
    size=256
    y,x=np.mgrid[0:size,0:size].astype(np.float32)
    x=(x+.5)/size-.5;y=(y+.5)/size-.5
    r=np.hypot(x,y);angle=np.arctan2(y,x)
    def smooth(v,a,b):
        t=np.clip((v-a)/(b-a),0,1)
        return t*t*(3-2*t)
    def mix(a,b,t):
        return a*(1-t[...,None])+b*t[...,None]
    white=np.broadcast_to(np.array([.91,.87,.82],dtype=np.float32),(size,size,3))
    fibers=.5+.25*np.sin(37*angle+17*r)+.15*np.sin(61*angle-23*r)
    iris=mix(np.array([.24,.135,.075]),np.array([.55,.32,.16]),np.clip(fibers,0,1))
    iris=mix(iris,np.array([.095,.062,.045]),smooth(r,.195,.24))
    iris=mix(np.array([.025,.018,.016]),iris,smooth(r,.090,.105))
    rgb=mix(iris,white,smooth(r,.242,.255))
    pixels=np.concatenate((rgb,np.ones((size,size,1),dtype=np.float32)),axis=2).astype(np.float32)
    image=bpy.data.images.new('SERA_BakedEyePigment',width=size,height=size,alpha=True)
    image.colorspace_settings.name='sRGB'
    image.pixels.foreach_set(pixels.ravel());image.update();image.pack()
    mat=bpy.data.materials.new('SERA_EyePigment')
    mat.use_nodes=True
    nodes=mat.node_tree.nodes;links=mat.node_tree.links
    bsdf=nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value=.36
    tex=nodes.new('ShaderNodeTexImage');tex.image=image;tex.extension='EXTEND'
    uv=nodes.new('ShaderNodeUVMap')
    layer=obj.data.uv_layers.new(name='SERA_EyeProjection')
    uv.uv_map=layer.name
    obj.data.uv_layers.active=layer
    layer.active_render=True
    links.new(uv.outputs['UV'],tex.inputs['Vector'])
    links.new(tex.outputs['Color'],bsdf.inputs['Base Color'])
    coords=[obj.matrix_world@v.co for v in obj.data.vertices]
    bounds={}
    for side in (-1,1):
        p=[v for v in coords if v.x*side>0]
        if not p:raise RuntimeError('Missing bilateral eye geometry')
        lo=min(v.x for v in p);hi=max(v.x for v in p)
        zlo=min(v.z for v in p);zhi=max(v.z for v in p)
        bounds[side]=((lo+hi)*.5,(zlo+zhi)*.5,max(.001,hi-lo))
    for loop in obj.data.loops:
        p=coords[loop.vertex_index]
        cx,cz,width=bounds[1 if p.x>=0 else -1]
        layer.data[loop.index].uv=(.5+(p.x-cx)/width,.5+(p.z-cz)/width)
    obj.data.materials.clear();obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.material_index=0;poly.use_smooth=True
    return image
