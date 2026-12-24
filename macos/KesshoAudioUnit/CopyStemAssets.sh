#!/bin/sh
set -eu
source_dir="$SRCROOT/../../public/samples"
resource_dir="$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/StemAssets"
mkdir -p "$resource_dir"
n=1
while [ "$n" -le 64 ]; do
  key=$(printf '%02d' "$n")
  cp "$source_dir/Piano/piano_$key.mp3" "$resource_dir/"
  n=$((n + 1))
done
cp "$source_dir/Ghetary-Waves-Rocks_120s_m_441_cl-normalized.mp3" "$resource_dir/"
