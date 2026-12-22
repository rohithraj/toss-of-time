#!/bin/bash
# full pipeline: pose (numpy IK) -> Blender skin/pose/subdivide -> GLB
# env: HAND_THUMB_TGT, HAND_WRIST, BUILD_ARGS, NAME, BL_ARGS
set -e
cd "$(dirname "$0")"
python3 pose_hand.py | grep -v "^finger"
blender -b --factory-startup -P blender_pose.py -- build/cage.npz build/posed.npz weights=mh ${BL_ARGS:-} 2>&1 | grep -i "posed\|Traceback\|Error" || true
python3 build_glb.py build/posed.npz build/cage.npz --name ${NAME:-hand_test} ${BUILD_ARGS:-}
