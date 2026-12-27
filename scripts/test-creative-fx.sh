#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

core=cpp/KesshoCore
"${CXX:-c++}" -std=c++17 -O3 -ffp-contract=off -I. -I"$core/generated" -I"$core/src/modules" -I"$core/include" \
  "$core/tests/CreativeFxAudioTests.cpp" "$core/src/modules/KesshoCharacterReverbModule.cpp" \
  -o "$scratch/creative-fx"
(cd "$scratch" && ./creative-fx)
for group in standard layers frozen; do
  cmp "$scratch/$group.hex" "$core/tests/fixtures/creative-fx/$group.hex"
done
KESSHO_CREATIVE_FIXTURE_PATH="$scratch/standard.hex" \
KESSHO_CREATIVE_LAYER_FIXTURE_PATH="$scratch/layers.hex" \
KESSHO_CREATIVE_FROZEN_FIXTURE_PATH="$scratch/frozen.hex" \
KESSHO_CHARACTER_BANK_PATH="$scratch/bank.txt" \
node --import tsx --test src/audio/coreProductCreative*.test.ts src/audio/creativeFxRangeTargets.test.ts \
  src/ui/creativeFx/*.test.ts

node --import tsx scripts/test-creative-fx-wasm.mjs
