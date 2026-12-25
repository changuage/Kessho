#pragma once

#include <stdint.h>

#include "KesshoCore/KesshoProductChord.h"
#include "KesshoCore/KesshoProductTypes.h"

#define KESSHO_PRODUCT_SOUNDSCAPE_TEXTURE_PARAM_COUNT 69u
#define KESSHO_PRODUCT_SOUNDSCAPE_MODULE_PARAM_COUNT 105u
#define KESSHO_PRODUCT_PAD_OVERRIDE_PARAM_COUNT 58u
#define KESSHO_PRODUCT_LEAD_OVERRIDE_PARAM_COUNT 112u
#define KESSHO_PRODUCT_DRUM_OVERRIDE_PARAM_COUNT 245u
#define KESSHO_PRODUCT_FX_NODE_COUNT 10u
#define KESSHO_PRODUCT_FX_ROUTE_COUNT (KESSHO_PRODUCT_FX_NODE_COUNT * KESSHO_PRODUCT_FX_NODE_COUNT)
#define KESSHO_PRODUCT_FX_GRAPH_VERSION 1u

typedef struct KesshoProductTransportSnapshot {
  uint32_t running;
  float bpm;
  uint32_t beats_per_bar;
  uint32_t bars_per_phrase;
  float swing;
  uint32_t reserved0;
} KesshoProductTransportSnapshot;

typedef struct KesshoProductHarmonySnapshot {
  float root_midi;
  uint32_t scale_id;
  float tension;
  uint32_t chord_mode;
  uint32_t voicing_mode;
  uint32_t control_mode;
  uint32_t control_strength;
  uint32_t active_source;
  int32_t active_step_index;
  uint32_t authoring_available;
  uint32_t note_pool_count;
  float note_pool_midi[8];
  float bass_midi;
  uint32_t next_note_pool_count;
  float next_note_pool_midi[8];
  uint32_t next_source;
  int32_t next_step_index;
  float chord_interval_seconds;
  char seed_material[128];
  uint32_t next_phrase_index_low;
  uint32_t next_phrase_index_high;
  uint32_t next_progression_phrase_index_low;
  uint32_t next_progression_phrase_index_high;
  float phrase_length_seconds;
  float progression_phrase_seconds;
  float voicing_spread;
  float detune_cents;
  uint32_t scale_mode;
  uint32_t phrases_until_change;
  int32_t current_degree;
  uint32_t progression_step;
  uint32_t tension_arc_type;
  uint32_t tension_arc_phrases_remaining;
  uint32_t cof_enabled;
  int32_t cof_current_step;
  uint32_t cof_phrase_counter;
  int32_t cof_home_root;
  uint32_t cof_drift_rate;
  uint32_t cof_drift_direction;
  uint32_t cof_drift_range;
  // Canonical global Harmony progression (fixed-capacity, audio-thread safe).
  uint32_t canonical_progression_enabled;
  uint32_t canonical_progression_event_count;
  uint32_t canonical_progression_current_event;
  uint32_t canonical_progression_bars_per_phrase;
  uint32_t canonical_progression_source[64];  // 0 auto, 1 chord
  KesshoProductChordIntent canonical_progression_chord[64];  // used when source == 1 (chord)
  uint32_t canonical_progression_note_count[64];
  KesshoProductChordNote canonical_progression_notes[64 * KESSHO_PRODUCT_CHORD_MAX_NOTES];
  uint32_t canonical_progression_duration_unit[64];
  uint32_t canonical_progression_duration_value[64];
  // Reserved for snapshot ABI compatibility. Live state belongs to the event stream.
  uint32_t reserved_harmony[70];
  uint32_t morph_endpoint_count;
  float morph_endpoint_root_midi[2];
  uint32_t morph_endpoint_scale_id[2];
  float morph_endpoint_tension[2];
  uint32_t morph_plan_revision;
  float morph_plan_phase;
  uint32_t morph_common_pair_count;
  float morph_common_pair_source[8];
  float morph_common_pair_target[8];
  uint32_t morph_voice_pair_count;
  float morph_voice_pair_source[8];
  float morph_voice_pair_target[8];
  uint32_t morph_unmatched_a_count;
  float morph_unmatched_a[8];
  uint32_t morph_unmatched_b_count;
  float morph_unmatched_b[8];
  uint32_t morph_cof_root_path_count;
  float morph_cof_root_path[13];
  uint32_t morph_scale_handover_from;
  uint32_t morph_scale_handover_to;
  float morph_scale_handover_at;
} KesshoProductHarmonySnapshot;

typedef struct KesshoProductSourceSnapshot {
  uint32_t enabled;
  uint32_t source_id;
  uint32_t preset_id;
  uint32_t source_preset_a_id;
  uint32_t source_preset_b_id;
  uint32_t lead_envelope_override_enabled;
  uint32_t lead_algorithm_preset_a_enabled;
  uint32_t asset_id;
  float level;
  float morph;
  float distance;
  float expression;
  float dry_gain;
  float reverb_send;
  float delay_a_send;
  float delay_b_send;
  float granular_send;
  float degrade_send;
  float spectral_freeze_send;
  float diffuse_send;
  float post_lpf_hz;
  float stereo_width;
  float post_lpf_key_tracking;
  float lead_vibrato_depth;
  float lead_vibrato_rate;
  float lead_glide;
  uint32_t exact_pad_param_count;
  float exact_pad_params[KESSHO_PRODUCT_PAD_OVERRIDE_PARAM_COUNT];
  uint32_t pad_override_count;
  uint32_t pad_override_indices[KESSHO_PRODUCT_PAD_OVERRIDE_PARAM_COUNT];
  float pad_override_values[KESSHO_PRODUCT_PAD_OVERRIDE_PARAM_COUNT];
  uint32_t exact_lead_param_count;
  float exact_lead_params[KESSHO_PRODUCT_LEAD_OVERRIDE_PARAM_COUNT];
  uint32_t lead_override_count;
  uint32_t lead_override_indices[KESSHO_PRODUCT_LEAD_OVERRIDE_PARAM_COUNT];
  float lead_override_values[KESSHO_PRODUCT_LEAD_OVERRIDE_PARAM_COUNT];
  uint32_t exact_drum_param_count;
  float exact_drum_params[KESSHO_PRODUCT_DRUM_OVERRIDE_PARAM_COUNT];
  uint32_t drum_override_count;
  uint32_t drum_override_indices[KESSHO_PRODUCT_DRUM_OVERRIDE_PARAM_COUNT];
  float drum_override_values[KESSHO_PRODUCT_DRUM_OVERRIDE_PARAM_COUNT];
  uint32_t drum_voice_preset_a_ids[7];
  uint32_t drum_voice_preset_b_ids[7];
  float drum_voice_morphs[7];
  float attack_seconds;
  float decay_seconds;
  float sustain;
  float hold_seconds;
  float release_seconds;
  uint32_t sample_library_id;
  uint32_t sample_role_id;
  uint32_t sample_articulation_id;
  uint32_t sample_selection_mode;
  uint32_t sample_dynamic_mode;
  uint32_t sample_fixed_dynamic_id;
  uint32_t sample_loop_enabled;
  uint32_t sample_max_voices;
  uint32_t sample_variant_mode;
  // 0 preserves the old shared Piano route; 1..4 are explicit Skip/EQ1/EQ2/Sidechain.
  uint32_t sample_dynamics_bus;
} KesshoProductSourceSnapshot;

typedef struct KesshoProductSequencerLaneSnapshot {
  uint32_t enabled;
  uint32_t muted;
  uint32_t target_source_id;
  uint32_t step_count;
  uint32_t fill_count;
  int32_t rotation;
  uint32_t clock_division;
  float swing;
  float probability;
  uint32_t ratchet;
  uint32_t trig_condition;
  float midi_note;
  float velocity;
  float hold_seconds;
  float morph;
  float distance;
  float expression;
  uint32_t seed;
  uint32_t bar_reset;
  uint32_t phrase_reset;
  uint32_t manual_step_mask_low;
  uint32_t manual_step_mask_high;
  float tempo_multiplier;
  float initial_start_delay_seconds;
  uint32_t sequencer_mode;
} KesshoProductSequencerLaneSnapshot;

typedef struct KesshoProductAnchorWalkerLayerSnapshot {
  uint32_t enabled;
  int32_t transpose_semitones;
  int32_t diatonic_offset;
  uint32_t tuning;
  uint32_t motion;
  float delay_seconds;
  float gate_ratio;
  float velocity_scale;
  float velocity_offset;
  uint32_t target_source_id;
} KesshoProductAnchorWalkerLayerSnapshot;

typedef struct KesshoProductAnchorWalkerSnapshot {
  uint32_t enabled;
  uint32_t mode;
  uint32_t play_mode;
  uint32_t target_source_id;
  uint32_t anchor_source;
  float manual_anchor_midi;
  uint32_t snap_source;
  uint32_t custom_pitch_class_mask;
  uint32_t trigger_mode;
  uint32_t boundary_mode;
  uint32_t keyboard_range;
  uint32_t show_linked_outputs;
  uint32_t auto_rate;
  uint32_t auto_feel;
  float swing;
  uint32_t lead_mode;
  uint32_t mw_to_velocity;
  uint32_t pitch_wheel_walk;
  int32_t gesture_pattern[16];
  uint32_t gesture_pattern_length;
  int32_t active_pad_delta;
  uint32_t layer_preset;
  float spread_seconds;
  uint32_t layer_count;
  KesshoProductAnchorWalkerLayerSnapshot layers[4];
  float output_range_min;
  float output_range_max;
  uint32_t seed;
  uint32_t reserved0;
} KesshoProductAnchorWalkerSnapshot;

typedef struct KesshoProductOrbitNoteSnapshot {
  uint32_t enabled;
  float radius_norm;
  float phase;
  uint32_t speed_mode;
  float speed_value;
  int32_t direction;
  uint32_t pitch_mode;
  float midi_note;
  int32_t harmony_degree;
  float pitch_range_min;
  float pitch_range_max;
  float velocity;
  uint32_t velocity_range_enabled;
  float velocity_min;
  float velocity_max;
  float gate_beats;
  uint32_t gate_range_enabled;
  float gate_min_beats;
  float gate_max_beats;
  float probability;
  uint32_t target_source_id;
  uint32_t seed;
} KesshoProductOrbitNoteSnapshot;

typedef struct KesshoProductOrbitSequencerSnapshot {
  uint32_t enabled;
  uint32_t target_source_id;
  uint32_t trigger_line_count;
  uint32_t clock_mode;
  float bpm_percent;
  float speed_offset;
  float global_offset;
  float even_offset;
  float free_offset;
  uint32_t even_reverse_mode;
  uint32_t constellation_mode;
  uint32_t quantize_to_harmony;
  uint32_t snap_source;
  float pitch_range_min;
  float pitch_range_max;
  float spline_h1_x;
  float spline_h1_y;
  float spline_h2_x;
  float spline_h2_y;
  float spline_tip_x;
  float spline_tip_y;
  uint32_t spline_spin_enabled;
  int32_t spline_spin_direction;
  float base_angle;
  uint32_t note_count;
  uint32_t seed;
  KesshoProductOrbitNoteSnapshot notes[32];
} KesshoProductOrbitSequencerSnapshot;

// Random lane settings (sequencer_mode 3). mode 0 plays chords, 1 plays notes.
// part_id is the slot's stable identity: it seeds the lane's own random stream
// and never changes when slots are reordered.
typedef struct KesshoProductRandomSlotSnapshot {
  uint32_t mode;
  uint32_t part_id;
  uint32_t voice_count;
  float wave_spread;
  int32_t octave;
  uint32_t voice_mask;
  uint32_t pad2_voice_assign;
  uint32_t pad_split;
  uint32_t fit_envelope_to_chord;
  float phrase_seconds;
  float density;
  int32_t notes_octave;
  uint32_t octave_range;
  float hold_seconds;
  float velocity_min;
  float velocity_max;
  float chord_bias;
  float initial_delay_seconds;
} KesshoProductRandomSlotSnapshot;

// Drum kits occupy the same payload as a Synth Random player. Each byte
// holds an explicit-bit and seven voice bits, with zero meaning inherit.
typedef struct KesshoProductDrumKitSnapshot {
  uint8_t steps[64];
  uint32_t program_bytes;
  uint32_t reserved;
} KesshoProductDrumKitSnapshot;

typedef struct KesshoProductSequencerLaneModeSnapshot {
  KesshoProductAnchorWalkerSnapshot anchor_walker;
  // Drum Steps and Groove never use the Orbit player. A nonzero
  // kit.program_bytes selects the drum program in this region.
  union {
    KesshoProductOrbitSequencerSnapshot orbit;
    uint8_t groove_program[8 + 64 * 32];
  };
  union {
    KesshoProductRandomSlotSnapshot random;
    KesshoProductDrumKitSnapshot kit;
  };
} KesshoProductSequencerLaneModeSnapshot;

typedef struct KesshoProductSequencerSnapshot {
  uint32_t lane_count;
  KesshoProductSequencerLaneSnapshot lanes[16];
  KesshoProductSequencerLaneModeSnapshot mode_states[16];
} KesshoProductSequencerSnapshot;

typedef struct KesshoProductJourneySnapshot {
  uint32_t enabled;
  float morph_phase;
  float morph_rate_bars;
  uint32_t reserved0;
} KesshoProductJourneySnapshot;

typedef struct KesshoProductGranularVoiceSnapshot {
  uint32_t enabled;
  uint32_t mode;
  uint32_t slice;
  float speed;
  float scan_rate;
  uint32_t reverse;
  float pitch;
  float write_follow;
  float density;
  float grain_size_ms;
  float spray;
  float position_spray;
  float timing_spray;
  float lookback;
  float write_guard;
  uint32_t pitch_mode;
  float pitch_spread;
  float pitch_jitter_cents;
  float pitch_quantize;
  float reverse_chance;
  float bloom;
  float glide;
  uint32_t cloud_style;
  uint32_t anchor_pattern;
  float loop_crossfade_ms;
  float grain_octave_probability;
  float attack_seconds;
  float decay_seconds;
  float gain;
  float pan;
  float blur;
  float stereo_spread;
  float position_lfo_rate;
  float position_lfo_depth;
  float pan_lfo_rate;
  float reverse_lfo_rate;
  float record_lfo_rate;
  uint32_t euclid_gated;
  uint32_t euclid_muted;
} KesshoProductGranularVoiceSnapshot;

typedef struct KesshoProductFxSnapshot {
  float granular_mix;
  uint32_t granular_enabled;
  uint32_t granular_freeze;
  uint32_t granular_freeze_with_feedback;
  float granular_feedback;
  float granular_feedback_lpf_hz;
  float granular_reverb_lpf_hz;
  float granular_output_lpf_hz;
  float granular_buffer_seconds;
  uint32_t granular_grain_shape;
  float granular_bus_diffusion;
  float granular_timing_randomness;
  float granular_chord_bias;
  uint32_t granular_quality;
  uint32_t granular_max_grains;
  float granular_spray_macro;
  float granular_cloud_macro;
  float granular_pitch_macro;
  float granular_legacy_jitter_ms;
  float granular_legacy_probability;
  uint32_t granular_legacy_pitch_mode;
  float granular_legacy_pitch_spread;
  uint32_t granular_legacy_max_grains;
  float granular_legacy_feedback;
  KesshoProductGranularVoiceSnapshot granular_voices[4];
  uint32_t delay_a_enabled;
  float delay_a_time_left_ms;
  float delay_a_time_right_ms;
  float delay_a_feedback;
  float delay_a_mix;
  float delay_a_filter_hz;
  uint32_t delay_a_filter_type;
  float delay_a_mod_rate_hz;
  float delay_a_mod_depth_ms;
  uint32_t delay_a_ping_pong;
  float delay_a_duck;
  float delay_a_width;
  float delay_a_cross_feed_filter_hz;
  uint32_t delay_b_enabled;
  float delay_b_activity;
  float delay_b_repeats;
  float delay_b_base_time_ms;
  float delay_b_tone;
  float delay_b_vibrato;
  float delay_b_mix;
  uint32_t delay_b_space_mode;
  uint32_t delay_b_pattern;
  uint32_t delay_b_warp;
  float delay_b_warp_intensity;
  float delay_b_spread;
  uint32_t delay_b_tape_head_mask;
  float delay_b_tape_head_levels[4];
  float delay_b_tape_head_pans[4];
  float reverb_mix;
  uint32_t reverb_type;
  uint32_t reverb_quality;
  float reverb_decay;
  float reverb_size;
  float reverb_damping;
  float reverb_diffusion;
  float reverb_modulation;
  float reverb_predelay_ms;
  float reverb_width;
  float reverb_shimmer_amount;
  float reverb_shimmer_pitch;
  float reverb_slow_rate_hz;
  float reverb_slow_depth;
  float reverb_reverse_amount;
  float reverb_reverse_length_sec;
  float reverb_chorus_rate_hz;
  float reverb_chorus_depth;
  uint32_t reverb_mod_character;
  float reverb_damp_low;
  float reverb_damp_high;
  float reverb_crossover_hz;
  float reverb_input_tone;
  float reverb_shimmer_feedback;
  float reverb_bloom;
  float reverb_warp;
  float reverb_cross_feed;
  float reverb_early_reflections;
  float reverb_air_absorption;
  uint32_t reverb_saturation_mode;
  float reverb_transient_smooth;
  float reverb_er_lp_freq;
  float reverb_pre_comp_threshold;
  float reverb_pre_comp_knee;
  float reverb_pre_comp_ratio;
  float reverb_pre_comp_attack_ms;
  float reverb_pre_comp_release_ms;
  float reverb_pre_comp_makeup;
  uint32_t reverb_chord_wash;
  uint32_t reverb_resolution_bloom;
  float spectral_freeze_mix;
  uint32_t spectral_freeze_enabled;
  uint32_t spectral_freeze_active;
  uint32_t spectral_freeze_mode;
  uint32_t spectral_freeze_capture_serial;
  float spectral_freeze_stretch_speed;
  uint32_t spectral_freeze_direction;
  float spectral_freeze_position;
  float spectral_freeze_refresh;
  float spectral_freeze_input_sensitivity;
  float spectral_freeze_diffusion;
  float spectral_freeze_tone;
  float spectral_freeze_width;
  float spectral_freeze_sustain;
  uint32_t spectral_freeze_routing;
  float spectral_freeze_reverb_crossfade;
  float dynamics_drive;
  uint32_t dynamics_master_saturation_enabled;
  uint32_t dynamics_master_saturation_mode;
  uint32_t dynamics_master_saturation_quality;
  float dynamics_master_saturation_tone;
  float dynamics_master_saturation_bias;
  uint32_t dynamics_enabled;
  uint32_t dynamics_drift_enabled;
  uint32_t dynamics_drift_mode;
  uint32_t dynamics_drift_quality;
  float dynamics_drift_anti_comb;
  float dynamics_drift_diffusion;
  float dynamics_drift_mix;
  float dynamics_drift_age;
  float dynamics_drift_bias;
  float dynamics_drift_lpg_amount;
  float dynamics_drift_resonance;
  float dynamics_drift_stereo;
  float dynamics_drift_env_follow;
  float dynamics_drift_depth;
  float dynamics_drift_rate;
  float dynamics_drift_damp;
  uint32_t dynamics_erosion_enabled;
  uint32_t dynamics_erosion_quality;
  float dynamics_erosion_event_amount;
  float dynamics_erosion_profile_amount;
  float dynamics_erosion_dither_amount;
  float dynamics_erosion_mix;
  float dynamics_erosion_age;
  float dynamics_erosion_generation;
  float dynamics_erosion_alias;
  float dynamics_erosion_wow;
  float dynamics_erosion_flutter;
  float dynamics_erosion_drift;
  float dynamics_erosion_wobble_speed;
  float dynamics_erosion_tone;
  float dynamics_degrade_hp;
  float dynamics_degrade_lp;
  float dynamics_erosion_noise;
  float dynamics_erosion_saturation;
  float dynamics_erosion_corrosion;
  float dynamics_mod_slow_wow;
  float dynamics_mod_slow_flutter;
  float dynamics_mod_slow_lp;
  float dynamics_mod_slow_wet;
  float dynamics_mod_slow_dropout;
  float dynamics_mod_slow_alias;
  float dynamics_mod_flutter_wow;
  float dynamics_mod_flutter_flutter;
  float dynamics_mod_flutter_lp;
  float dynamics_mod_flutter_wet;
  float dynamics_mod_flutter_dropout;
  float dynamics_mod_flutter_alias;
  float dynamics_mod_random_wow;
  float dynamics_mod_random_flutter;
  float dynamics_mod_random_lp;
  float dynamics_mod_random_wet;
  float dynamics_mod_random_dropout;
  float dynamics_mod_random_alias;
  float dynamics_mod_env_wow;
  float dynamics_mod_env_flutter;
  float dynamics_mod_env_lp;
  float dynamics_mod_env_wet;
  float dynamics_mod_env_dropout;
  float dynamics_mod_env_alias;
  float dynamics_mod_noise_wow;
  float dynamics_mod_noise_flutter;
  float dynamics_mod_noise_lp;
  float dynamics_mod_noise_wet;
  float dynamics_mod_noise_dropout;
  float dynamics_mod_noise_alias;
  uint32_t dynamics_saturation_enabled;
  uint32_t dynamics_saturation_mode;
  uint32_t dynamics_saturation_quality;
  float dynamics_saturation_drive;
  float dynamics_saturation_tone;
  float dynamics_saturation_bias;
  uint32_t dynamics_end_comp_enabled;
  uint32_t dynamics_end_comp_mode;
  float dynamics_end_comp_threshold;
  float dynamics_end_comp_knee;
  float dynamics_end_comp_ratio;
  float dynamics_end_comp_attack_ms;
  float dynamics_end_comp_release_ms;
  float dynamics_end_comp_makeup;
  float dynamics_end_comp_mix;
  float dynamics_end_comp_detector_hp;
  float dynamics_end_comp_detector_tilt;
  float dynamics_end_comp_auto_makeup;
  float dynamics_end_comp_program_release;
  float dynamics_end_comp_peak_blend;
  float dynamics_end_comp_clarity;
  float dynamics_end_comp_two_band_amount;
  float dynamics_end_comp_band_split;
  uint32_t dynamics_eq1_enabled;
  float dynamics_eq1_input_gain_db;
  float dynamics_eq1_output_gain_db;
  float dynamics_eq1_mix;
  uint32_t dynamics_eq1_low_type;
  float dynamics_eq1_low_freq;
  float dynamics_eq1_low_gain_db;
  float dynamics_eq1_low_q;
  float dynamics_eq1_low_slope;
  float dynamics_eq1_mid_freq;
  float dynamics_eq1_mid_gain_db;
  float dynamics_eq1_mid_q;
  uint32_t dynamics_eq1_high_type;
  float dynamics_eq1_high_freq;
  float dynamics_eq1_high_gain_db;
  float dynamics_eq1_high_q;
  float dynamics_eq1_high_slope;
  uint32_t dynamics_eq2_enabled;
  float dynamics_eq2_input_gain_db;
  float dynamics_eq2_output_gain_db;
  float dynamics_eq2_mix;
  uint32_t dynamics_eq2_low_type;
  float dynamics_eq2_low_freq;
  float dynamics_eq2_low_gain_db;
  float dynamics_eq2_low_q;
  float dynamics_eq2_low_slope;
  float dynamics_eq2_mid_freq;
  float dynamics_eq2_mid_gain_db;
  float dynamics_eq2_mid_q;
  uint32_t dynamics_eq2_high_type;
  float dynamics_eq2_high_freq;
  float dynamics_eq2_high_gain_db;
  float dynamics_eq2_high_q;
  float dynamics_eq2_high_slope;
  uint32_t sidechain_enabled;
  uint32_t sidechain_key_a;
  uint32_t sidechain_key_b;
  float sidechain_key_a_weight;
  float sidechain_key_b_weight;
  float sidechain_amount;
  float sidechain_threshold;
  float sidechain_ratio;
  float sidechain_knee;
  float sidechain_attack_ms;
  float sidechain_hold_ms;
  float sidechain_release_ms;
  float sidechain_makeup;
  float sidechain_mix;
  float sidechain_curve;
  float sidechain_detector_hp;
  float sidechain_detector_lp;
  float sidechain_pad1_target;
  float sidechain_pad2_target;
  float sidechain_lead1_target;
  float sidechain_lead2_target;
  float sidechain_piano_target;
  float sidechain_granular_target;
  float sidechain_delay_a_target;
  float sidechain_delay_b_target;
  float sidechain_reverb_target;
} KesshoProductFxSnapshot;

typedef struct KesshoProductRoutingSnapshot {
  float delay_a_to_delay_b;
  float delay_b_to_delay_a;
  float delay_to_reverb;
  float granular_to_reverb;
  float delay_a_to_granular;
  float delay_b_to_granular;
  float delay_b_to_reverb;
  float granular_to_delay_a;
  float granular_to_delay_b;
  float delay_a_to_degrade;
  float delay_b_to_degrade;
  float granular_to_degrade;
  float reverb_to_degrade;
  float degrade_to_reverb;
  float degrade_return_level;
  uint32_t dynamics_pad1_bus;
  uint32_t dynamics_pad2_bus;
  uint32_t dynamics_lead1_bus;
  uint32_t dynamics_lead2_bus;
  uint32_t dynamics_piano_bus;
  uint32_t dynamics_drum_bus;
  uint32_t dynamics_granular_bus;
  uint32_t dynamics_waves_bus;
  uint32_t dynamics_water_bus;
  uint32_t dynamics_insects_bus;
  uint32_t dynamics_nature_bus;
  uint32_t dynamics_delay_a_bus;
  uint32_t dynamics_delay_b_bus;
  uint32_t dynamics_degrade_bus;
  uint32_t dynamics_reverb_bus;
  uint32_t fx_graph_version;
  float fx_route_amount[KESSHO_PRODUCT_FX_ROUTE_COUNT];
  uint32_t fx_route_modulation[KESSHO_PRODUCT_FX_ROUTE_COUNT];
  uint32_t fx_edge_mask[KESSHO_PRODUCT_FX_NODE_COUNT];
  uint32_t fx_dynamics_bus[KESSHO_PRODUCT_FX_NODE_COUNT];
} KesshoProductRoutingSnapshot;

typedef struct KesshoProductMasterSnapshot {
  float gain;
  float limiter_ceiling_db;
} KesshoProductMasterSnapshot;

typedef struct KesshoProductRngSnapshot {
  uint32_t seed;
  uint32_t state;
} KesshoProductRngSnapshot;

typedef struct KesshoProductEvolutionSnapshot {
  float amount;
  uint32_t state;
} KesshoProductEvolutionSnapshot;

// Settings shared by every Random lane and by Steps-lane pad ownership.
typedef struct KesshoProductArrangementSnapshot {
  float source_hold_seconds[8];
  uint32_t pad_euclid_owned_voice_mask;
} KesshoProductArrangementSnapshot;

#define KESSHO_PRODUCT_SOURCE_MORPH_AUTOMATION_COUNT 11u

typedef struct KesshoProductSourceMorphAutomationSnapshot {
  uint32_t enabled;
  uint32_t mode;
  float phrases_per_cycle;
  uint32_t seed;
} KesshoProductSourceMorphAutomationSnapshot;

typedef struct KesshoProductSonicRuntimeSnapshot {
  KesshoProductSourceMorphAutomationSnapshot
      source_morph[KESSHO_PRODUCT_SOURCE_MORPH_AUTOMATION_COUNT];
} KesshoProductSonicRuntimeSnapshot;

typedef struct KesshoProductSnapshotV2 {
  uint32_t version;
  uint32_t schema_hash;
  KesshoProductTransportSnapshot transport;
  KesshoProductHarmonySnapshot harmony;
  KesshoProductSourceSnapshot sources[8];
  KesshoProductSequencerSnapshot synth_euclid;
  KesshoProductSequencerSnapshot drum_euclid;
  KesshoProductJourneySnapshot journey;
  KesshoProductFxSnapshot fx;
  KesshoProductRoutingSnapshot routing;
  KesshoProductMasterSnapshot master;
  KesshoProductRngSnapshot rng;
  KesshoProductEvolutionSnapshot evolution;
  uint32_t asset_refs[32];
  float asset_ref_levels[32];
  uint32_t soundscape_texture_param_count;
  float soundscape_texture_params[KESSHO_PRODUCT_SOUNDSCAPE_TEXTURE_PARAM_COUNT];
  uint32_t soundscape_module_param_count;
  float soundscape_module_params[KESSHO_PRODUCT_SOUNDSCAPE_MODULE_PARAM_COUNT];
  KesshoProductArrangementSnapshot arrangement;
  KesshoProductSonicRuntimeSnapshot sonic_runtime;
} KesshoProductSnapshotV2;
