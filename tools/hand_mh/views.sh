#!/bin/bash
# usage: views.sh npzkey outname [glb]  -> 2x2 montage of hand-frame views
set -e
cd "$(dirname "$0")"
GLB=${3:-}
if [ -z "$GLB" ]; then python3 quick_glb.py ${NPZ:-build/cage.npz} ../../public/models/_dbg.glb ${1:-verts}; GLB=/models/_dbg.glb; fi
G="?glb=$GLB&nocoin=1&fov=26"
D=${D:-3.0}
python3 ../shoot_multi.py /tmp/v 480 480 palm "$G&cam=$D,0.6,0.3&target=0,0.6,0.1" radial "$G&cam=0.4,0.7,$D&target=0,0.6,0.1" dorsal "$G&cam=-$D,0.7,0.4&target=0,0.6,0.1" top "$G&cam=1.2,$D,1.6&target=0,0.6,0.1" > /dev/null
python3 -c "
from PIL import Image
ims=[Image.open('/tmp/v/'+n+'.png') for n in ['palm','radial','dorsal','top']]
m=Image.new('RGB',(960,960)); [m.paste(im,((i%2)*480,(i//2)*480)) for i,im in enumerate(ims)]; m.save('/home/antigravity/hand_work/shots/${2:-pose}.png')"
