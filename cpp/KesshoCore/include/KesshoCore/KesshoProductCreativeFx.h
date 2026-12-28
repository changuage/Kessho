#pragma once
#include <stdint.h>
/* Additive private evolution of Product ABI 9. Legacy SnapshotV2
 * width/hash and caller behavior are unchanged. Explicit model flags
 * select the prepared renderer at engine creation, never during render. */
#define KESSHO_PRODUCT_FX_FORM_FLAG 0x10000u
#define KESSHO_PRODUCT_FX_CHARACTER_FLAG 0x20000u
#define KESSHO_PRODUCT_FX_CREATIVE_MASK 0x30000u
#define KESSHO_PRODUCT_CREATIVE_FX_VERSION 1u
#define KESSHO_PRODUCT_CREATIVE_FX_CAPABILITY 5u
#define KESSHO_PRODUCT_CREATIVE_FX_MAX_BYTES 484u
