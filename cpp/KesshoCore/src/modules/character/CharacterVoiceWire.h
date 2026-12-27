#pragma once
#include "CharacterResolver.h"
#include <array>
#include <cstddef>
#include <cstring>
#include <limits>
namespace kessho::reverb_character {
// Separate additive opt-in record. Existing Product SnapshotV2 unmodified.
inline constexpr uint32_t wireMagic=0x3143524bu; // KRC1 little endian
inline constexpr size_t wireBytes=232;
inline constexpr uint32_t frozenMagic=0x3243524bu; // KRC2
inline constexpr size_t frozenWireBytes=wireBytes+4;
using VoiceWire=std::array<uint8_t,wireBytes>;
enum class VoiceDecode { Legacy, Character, Invalid };
inline void writeU32(VoiceWire& b,size_t& pos,uint32_t v){for(int i=0;i<4;++i)b[pos++]=uint8_t(v>>(8*i));}
inline uint32_t readU32(const uint8_t* b,size_t& pos){uint32_t x=0;for(int i=0;i<4;++i)x|=uint32_t(b[pos++])<<(8*i);return x;}
inline uint32_t floatBits(float v){uint32_t x;std::memcpy(&x,&v,4);return x;}
inline float bitsFloat(uint32_t v){float x;std::memcpy(&x,&v,4);return x;}
static_assert(sizeof(float)==4&&std::numeric_limits<float>::is_iec559);
inline bool encodeVoice(const State& s,VoiceWire& out){
 if(!valid(s)||s.freeze)return false;
 VoiceWire b{};size_t p=0;writeU32(b,p,wireMagic);writeU32(b,p,s.revision);writeU32(b,p,wireBytes);
 writeU32(b,p,s.macroPins);writeU32(b,p,s.advPins);writeU32(b,p,floatBits(s.character));
 for(const auto& a:s.macroAnchors)for(float v:a)writeU32(b,p,floatBits(v));
 for(const auto& a:s.advAnchors)for(float v:a)writeU32(b,p,floatBits(v));
 // Unowned held values are canonical zero, not a second authority.
 for(size_t j=0;j<MacroCount;++j)writeU32(b,p,(s.macroPins&(1u<<j))?floatBits(s.heldMacro[j]):0u);
 for(size_t j=0;j<AdvancedCount;++j)writeU32(b,p,(s.advPins&(1u<<j))?floatBits(s.heldAdv[j]):0u);
 if(p!=wireBytes)return false;
 out=b;return true;
}
inline VoiceDecode decodeVoice(const uint8_t* b,size_t n,State& out){
 if(n==0)return VoiceDecode::Legacy;
 if(!b||n!=wireBytes)return VoiceDecode::Invalid;
 size_t p=0;State s{};
 if(readU32(b,p)!=wireMagic)return VoiceDecode::Invalid;
 s.revision=readU32(b,p);if(s.revision!=version||readU32(b,p)!=wireBytes)return VoiceDecode::Invalid;
 s.macroPins=readU32(b,p);s.advPins=readU32(b,p);s.character=bitsFloat(readU32(b,p));
 for(auto& a:s.macroAnchors)for(float& v:a)v=bitsFloat(readU32(b,p));
 for(auto& a:s.advAnchors)for(float& v:a)v=bitsFloat(readU32(b,p));
 for(size_t j=0;j<MacroCount;++j){const uint32_t bits=readU32(b,p);if(!(s.macroPins&(1u<<j))&&bits!=0)return VoiceDecode::Invalid;s.heldMacro[j]=bitsFloat(bits);}
 for(size_t j=0;j<AdvancedCount;++j){const uint32_t bits=readU32(b,p);if(!(s.advPins&(1u<<j))&&bits!=0)return VoiceDecode::Invalid;s.heldAdv[j]=bitsFloat(bits);}
 if(p!=wireBytes||!valid(s))return VoiceDecode::Invalid;
 out=s;return VoiceDecode::Character;
}
// Preserve exact KRC1 bytes when unfrozen. KRC2 differs only in its
// explicit header and canonical true latch word; it never stores audio.
inline bool encodeVoiceRecord(const State& s,uint8_t* b,size_t n){
 if(!b||n!=(s.freeze?frozenWireBytes:wireBytes))return false;
 State plain=s;plain.freeze=false;VoiceWire old{};
 if(!encodeVoice(plain,old))return false;
 std::copy(old.begin(),old.end(),b);
 if(s.freeze){b[3]=0x32;b[4]=2;b[8]=uint8_t(frozenWireBytes);b[wireBytes]=1;b[wireBytes+1]=b[wireBytes+2]=b[wireBytes+3]=0;}
 return true;
}
inline VoiceDecode decodeVoiceRecord(const uint8_t* b,size_t n,State& out){
 if(n==wireBytes||n==0)return decodeVoice(b,n,out);
 if(!b||n!=frozenWireBytes)return VoiceDecode::Invalid;
 size_t p=0;if(readU32(b,p)!=frozenMagic||readU32(b,p)!=2||readU32(b,p)!=frozenWireBytes)return VoiceDecode::Invalid;
 p=wireBytes;if(readU32(b,p)!=1)return VoiceDecode::Invalid;
 VoiceWire plain{};std::copy_n(b,wireBytes,plain.begin());plain[3]=0x31;plain[4]=1;plain[8]=uint8_t(wireBytes);
 State s{};const auto result=decodeVoice(plain.data(),plain.size(),s);
 if(result==VoiceDecode::Character){s.freeze=true;out=s;}
 return result;
}
}
