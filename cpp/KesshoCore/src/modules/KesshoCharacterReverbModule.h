#pragma once
#include "KesshoModule.h"
#include "character/CharacterResolver.h"
namespace kessho::core {
inline constexpr int kCharacterVersionIndex=31;
inline constexpr int kCharacterIndex=32;
inline constexpr int kCharacterMacroIndex=33;
inline constexpr int kCharacterAdvancedIndex=kCharacterMacroIndex+reverb_character::MacroCount;
inline constexpr int kCharacterFreezeIndex=kCharacterAdvancedIndex+reverb_character::AdvancedCount;
inline constexpr int kCharacterWarp=kCharacterFreezeIndex+1;
inline constexpr int kCharacterBlend=kCharacterWarp+1;
inline constexpr int kCharacterCrossover=kCharacterBlend+1;
inline constexpr int kCharacterTime=kCharacterCrossover+1;
inline constexpr int kCharacterLinger=kCharacterTime+1;
inline constexpr int kCharacterParamCount=kCharacterLinger+1;
// Private typed transaction. First 31 legacy parameter positions are
// retained; shared Creative controls use slots 9/10/13/14/22, other legacy positions ignored; no Product ABI change.
bool configureCharacterReverbModule(IKesshoModule& module,const reverb_character::State& state);
}
