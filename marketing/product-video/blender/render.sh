#!/bin/bash
# blender/render.sh <out> [options of board.py]     e.g. blender/render.sh blender/look --still 40,100 --scale 40
cd "$(dirname "$0")/.."; out=$1; shift; nice -n 15 blender -b --factory-startup -P blender/board.py -- --out "$out" "$@" 2>&1 | grep -iE "error|traceback|line [0-9]" ; exit 0
