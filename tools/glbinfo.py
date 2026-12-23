"""Short facts about GLB files: python tools/glbinfo.py a.glb b.glb"""
import sys

from pygltflib import GLTF2

for f in sys.argv[1:]:
    g = GLTF2().load(f)
    tris = sum(g.accessors[p.indices].count // 3 for m in g.meshes for p in m.primitives)
    print(f, "tris", tris, "nodes", len(g.nodes), "materials", len(g.materials), "images", len(g.images), "bytes", g.buffers[0].byteLength)
