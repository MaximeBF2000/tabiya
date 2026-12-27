#!/bin/bash
# 3 music candidates, made locally with ACE-Step.
cd "$(dirname "$0")"
ACE=${ACE_STEP_DIR:-~/Desktop/Desk/programming/projects/webapps/songz/engine/ACE-Step-1.5}; SK=${VIDEO_SKILLS:-~/Desktop/Desk/codex_chats/video-skills}
"$ACE/.venv/bin/python" $SK/video-sound/scripts/music_ace.py music --bpm 120 --key "G major" --seconds 90 --seeds ${1:-11,22,33} --prompt "Playful premium product film music, 120 BPM, G major. Starts sparse and curious: dry pizzicato strings, wooden marimba notes and one low plucked bass, lots of space. At bar 6 a light crisp beat with brushed snaps and soft round sub bass enters. Builds steadily with warm analog synth chords, piano stabs and clever syncopated marimba motif. One bar almost silent, then a big bright joyful peak with full drums, strings and brass-like synths, ends on one long sustained warm chord. Witty, elegant, confident. Instrumental, no vocals, no choir, no guitar solo."
