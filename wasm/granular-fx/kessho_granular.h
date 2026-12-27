/**
 * Kessho Granular-FX Granular Engine — C API Header
 *
 * Full C++ port of granular-fx.worklet.ts for compilation to:
 *   - WebAssembly (via Emscripten) for web AudioWorklet
 *   - Native ARM/x86 for iOS/macOS (via CMake)
 *
 * All DSP runs in C++. JS retains only a thin AudioWorklet wrapper
 * that copies buffers and translates postMessage → C API calls.
 */

#ifndef KESSHO_GRANULAR_H
#define KESSHO_GRANULAR_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct KesshoGranularInstance KesshoGranularInstance;

// ═══════════════ Constants ═══════════════

#define KESSHO_NUM_VOICES       4
#define KESSHO_NUM_SLICES       16
#define KESSHO_MAX_GRAINS       64   // per-voice pool size
#define KESSHO_MAX_TOTAL_GRAINS 64   // global cap across all voices
#define KESSHO_MAX_BLOCK_SIZE   128
#define KESSHO_HANN_TABLE_SIZE  1024
#define KESSHO_PAN_TABLE_SIZE   256
#define KESSHO_XFADE_TABLE_SIZE 1024
#define KESSHO_ALLPASS_STAGES   4
#define KESSHO_MAX_SCALE_INTERVALS 12
#define KESSHO_MAX_CHORD_PITCHES    7
#define KESSHO_SINC_TAPS          8     // 8-point windowed sinc interpolation
#define KESSHO_SINC_OVERSAMPLING  256   // fractional offset resolution
#define KESSHO_SINC_TABLE_SIZE    (KESSHO_SINC_TAPS * KESSHO_SINC_OVERSAMPLING)
#define KESSHO_UNFREEZE_XFADE_SAMPLES 480  // ~10ms crossfade at 48kHz
#define KESSHO_GRANULAR_VISUAL_EVENT_CAPACITY 128

// Voice modes
#define KESSHO_MODE_CLEAN    0
#define KESSHO_MODE_GRANULAR 1
#define KESSHO_MODE_LEGACY   2  // deprecated: sanitized to KESSHO_MODE_GRANULAR

// Pitch modes (legacy)
#define KESSHO_PITCH_RANDOM   0
#define KESSHO_PITCH_HARMONIC 1

typedef struct KesshoGranularVisualEvent {
    float position_norm;
    float pan;
    float pitch_semi;
    float gain;
    float length_ms;
    int32_t voice;
    int32_t flags;
    int32_t cloud_style;
} KesshoGranularVisualEvent;

// Grain envelope shapes
#define KESSHO_GRAIN_SHAPE_TRIANGLE 0
#define KESSHO_GRAIN_SHAPE_SAW_UP   1
#define KESSHO_GRAIN_SHAPE_SAW_DOWN 2
#define KESSHO_GRAIN_SHAPE_SQUARE   3

// ═══════════════ Lifecycle ═══════════════

/**
 * Initialize the granular engine. Must be called once before any other function.
 * Allocates circular buffer, pre-computes LUTs, initializes all voice state.
 *
 * @param sample_rate   Audio sample rate (e.g. 44100, 48000)
 * @param buffer_seconds Circular buffer length in seconds (e.g. 16)
 * @return 0 on success, non-zero on failure
 */
enum KesshoGranularHistoryModel {
    KESSHO_GRANULAR_HISTORY_LEGACY = 0,
    KESSHO_GRANULAR_HISTORY_FIXED = 1
};
int granular_init(float sample_rate, float buffer_seconds);
/* New reader scheduler foundation: physical history is fixed at preparation. */
int granular_init_with_history(float sample_rate, float buffer_seconds, int history_model);
/* Private opt-in prepared scheduled-slice endpoint; requires fixed empty history on first entry. */
int granular_set_mosaic_controls(float time_ms, float activity, float repeats, float shape, float space, int variant);
int granular_set_mosaic_layer_rate(int layer, float rate);
/* Optional Form layer values. Each authored mask bit has one meaning. Zero
 * mask uses the exact original path; absent values are canonical zero. */
enum KesshoFormLayerMask {
 KESSHO_FORM_DIRECTION=1,KESSHO_FORM_POSITION=2,KESSHO_FORM_LENGTH=4,
 KESSHO_FORM_RENEWAL=8,KESSHO_FORM_MOTION=16,KESSHO_FORM_SCATTER=32,KESSHO_FORM_OFFSET=64
};
typedef struct KesshoFormLayerSettings {
 uint32_t mask,direction; /* 1 forward, 2 reverse, 3 alternate; zero follows old voice */
 float position,length_ms,renewal_ms,motion,scatter,offset;
} KesshoFormLayerSettings;
int granular_set_form_layers(const KesshoFormLayerSettings settings[4]);

/* Continuous private Form path. Initial prepared reference state remains available. */
int granular_set_form(float form);
int granular_set_form_filter(float tone);
int granular_set_form_seed(uint32_t seed);
int granular_get_form_pre_echo(float* left,float* right,int frames);
int granular_has_form_activity(void);
/* Mask: time=1, amount=2, recirculation=4. Unset values follow macro links. */
int granular_set_mosaic_echo_overrides(int mask,float delay_ms,float amount,float feedback);


/**
 * Destroy the granular engine and free all memory.
 */
void granular_destroy(void);

// ═══════════════ Buffer Access (zero-copy) ═══════════════

/**
 * Get pointer to input buffer (stereo interleaved: L0,R0,L1,R1,...).
 * JS writes input samples here before calling granular_process_block().
 * Size: MAX_BLOCK_SIZE * 2 floats.
 */
float* granular_get_input_ptr(void);

/**
 * Get pointer to output buffer (stereo interleaved: L0,R0,L1,R1,...).
 * JS reads output samples from here after granular_process_block() returns.
 * Size: MAX_BLOCK_SIZE * 2 floats.
 */
float* granular_get_output_ptr(void);

// ═══════════════ Processing ═══════════════

/**
 * Process one audio block. Input must already be written to the input buffer.
 * Output is written to the output buffer.
 *
 * @param block_size  Number of samples per channel (typically 128)
 */
void granular_process_block(int block_size);
void granular_process_planar(const float* in_l, const float* in_r,
                             float* out_l, float* out_r, int block_size);

// ═══════════════ Global Parameters ═══════════════

/**
 * Enable or disable the granular engine. When disabled, input passes through unchanged.
 */
void granular_set_enabled(int enabled);

/**
 * Set freeze state. When frozen, write head stops (buffer content is static).
 * @param frozen           1 = frozen, 0 = recording
 * @param with_feedback    1 = allow feedback writes even while frozen
 */
void granular_set_freeze(int frozen, int with_feedback);

/**
 * Set dry/wet output level (0.0–1.0).
 */
void granular_set_dry_wet(float level);

/**
 * Set feedback amount and lowpass cutoff.
 * @param amount  Feedback gain (0.0–0.85 for standard, 0.0–0.35 for legacy)
 * @param lpf_hz  Feedback lowpass filter cutoff in Hz (e.g. 8000)
 */
void granular_set_feedback(float amount, float lpf_hz);

/**
 * Set scale intervals for pitch quantization (up to 12 intervals).
 * Pass count=0 to disable quantization.
 * @param intervals  Array of semitone offsets within one octave (e.g. [0,2,4,5,7,9,11])
 * @param count      Number of intervals (0–12)
 */
void granular_set_scale(const int* intervals, int count);

/**
 * Set chord pitches and chord-bias blend for pitch quantization.
 * When chord_bias > 0, quantize_pitch blends toward chord tones.
 * @param pitches   Array of MIDI note offsets (semitones from root, up to 7)
 * @param count     Number of chord pitches (0–7)
 * @param bias      Blend amount 0.0–1.0 (0 = pure scale, 1 = chord tones only)
 */
void granular_set_chord_bias(const int* pitches, int count, float bias);

/**
 * Resize the circular buffer. Preserves existing content where possible.
 * @param buffer_seconds  New buffer length in seconds
 */
void granular_set_buffer_size(float buffer_seconds);

/**
 * Set the global grain envelope contour used by granular voices.
 * @param shape  KESSHO_GRAIN_SHAPE_*
 */
void granular_set_grain_shape(int shape);

/**
 * Set summed post-voice diffusion amount applied before output.
 * This is a musical macro intended to soften transient edges before
 * the signal reaches downstream delay/reverb.
 * @param amount  0.0–1.0
 */
void granular_set_bus_diffusion(float amount);

/**
 * Set timing randomness around the average grain interval.
 * 0 = near-periodic scheduler, 1 = wide timing spread around the target density.
 * @param amount  0.0–1.0
 */
void granular_set_timing_randomness(float amount);

void granular_set_quality_params(int quality, int max_grains, float spray_macro,
                                 float cloud_macro, float pitch_macro);

// ═══════════════ Per-Voice Parameters ═══════════════

/**
 * Set voice mode and enable state.
 * @param voice   Voice index (0–3)
 * @param enabled 1 = active, 0 = muted
 * @param mode    KESSHO_MODE_CLEAN or KESSHO_MODE_GRANULAR; legacy values are sanitized.
 */
void granular_set_voice_mode(int voice, int enabled, int mode);

/**
 * Set voice slice and position parameters.
 * @param voice        Voice index (0–3)
 * @param slice        Slice index (0–15)
 * @param speed        Playback speed (0 = LFO scan mode, 1 = normal)
 * @param scan_rate    Playback-rate multiplier used when speed=0 clean scan mode
 * @param reverse      1 = reverse playback
 * @param pitch        Pitch offset in semitones (-24 to +24)
 * @param write_follow Blend between slice position and write head (0–1)
 */
void granular_set_voice_position(int voice, int slice, float speed, float scan_rate,
                                int reverse, float pitch, float write_follow);

/**
 * Set voice grain parameters.
 * @param voice       Voice index (0–3)
 * @param density     Grains per second (1–64)
 * @param grain_size  Grain size in ms (10–500)
 * @param spray       Position randomization (0–1)
 * @param grain_oct   Probability of +12st shimmer (0–1)
 * @param attack      Attack time in seconds (0.001–0.5)
 * @param decay       Decay time in seconds (0.01–4.0)
 */
void granular_set_voice_grain(int voice, float density, float grain_size,
                             float spray, float grain_oct,
                             float attack, float decay);

/**
 * Set voice output parameters.
 * @param voice         Voice index (0–3)
 * @param gain          Output level (0–1)
 * @param pan           Stereo pan (-1 to +1)
 * @param blur          Allpass diffusion amount (0–1)
 * @param stereo_spread Pan randomization for grains (0–1)
 */
void granular_set_voice_output(int voice, float gain, float pan,
                              float blur, float stereo_spread);

/**
 * Set voice LFO rates.
 * @param voice          Voice index (0–3)
 * @param pos_rate       Position LFO rate (0–1, 0=off)
 * @param pos_depth      Position LFO depth (0–1)
 * @param pan_rate       Pan LFO rate (0–1, 0=off)
 * @param reverse_rate   Reverse LFO rate (0–1, 0=off)
 * @param record_rate    Record/write-follow LFO rate (0–1, 0=off)
 */
void granular_set_voice_lfo(int voice, float pos_rate, float pos_depth,
                           float pan_rate, float reverse_rate, float record_rate);

/**
 * Set Euclidean gating state for a voice.
 * @param voice  Voice index (0–3)
 * @param gated  1 = voice output gated by trigger envelope
 */
void granular_set_voice_euclid_gated(int voice, int gated);

/**
 * Set Euclidean mute state for a voice (silenced by Euclid mute/solo).
 * Voice is still counted for gain compensation to avoid volume jumps.
 * @param voice  Voice index (0–3)
 * @param muted  1 = voice silenced
 */
void granular_set_voice_euclid_muted(int voice, int muted);

void granular_set_voice_advanced(int voice, float position_spray, float timing_spray,
                                 float lookback, float write_guard, int pitch_mode,
                                 float pitch_spread, float pitch_jitter_cents,
                                 float pitch_quantize, float reverse_chance,
                                 float bloom, float glide, int cloud_style,
                                 int anchor_pattern, float loop_crossfade_ms);

// ═══════════════ Legacy Mode Parameters ═══════════════

/**
 * Deprecated ABI shim. Legacy params are ignored by the DSP engine.
 * @param jitter         Timing jitter in ms
 * @param probability    Grain trigger probability (0–1)
 * @param pitch_mode     KESSHO_PITCH_RANDOM or KESSHO_PITCH_HARMONIC
 * @param pitch_spread   Pitch spread in semitones
 * @param max_grains     Legacy-mode global grain cap (0–64)
 * @param feedback       Legacy feedback amount (0–0.35)
 */
void granular_set_legacy_params(float jitter, float probability, int pitch_mode,
                               float pitch_spread, int max_grains, float feedback);

// ═══════════════ Triggers & Events ═══════════════

/**
 * Euclidean trigger: restarts AD envelope for a voice, optionally overrides
 * slice, pitch, and reverse.
 *
 * @param voice            Voice index (0–3)
 * @param velocity         Trigger velocity (0–1)
 * @param slice_override   Slice index override (-1 = use voice param)
 * @param pitch_override   Pitch offset in semitones (added to voice pitch)
 * @param has_pitch        1 = pitch_override is active
 * @param reverse_override 1 = reverse, 0 = normal
 * @param has_reverse      1 = reverse_override is active
 */
void granular_euclid_trigger(int voice, float velocity, int slice_override,
                            float pitch_override, int has_pitch,
                            int reverse_override, int has_reverse);

/**
 * Supply random sequence for deterministic grain spawning.
 * @param data   Array of float values in [0, 1)
 * @param count  Number of values
 */
void granular_set_random_sequence(const float* data, int count);

// ═══════════════ State Queries ═══════════════

/**
 * Get normalized write head position (0–1).
 */
float granular_get_write_head(void);

/**
 * Get normalized read positions for all 4 voices.
 * @param out  Array of 4 floats to fill with positions (0–1)
 */
void granular_get_voice_positions(float* out);

/**
 * Get total number of active grains across all voices.
 */
int granular_get_active_grain_count(void);

/**
 * Copy newly spawned grain visual events since the last read.
 * Returns the number of events copied, capped by max_events.
 */
int granular_get_visual_events(KesshoGranularVisualEvent* out_events, int max_events);

/**
 * Get pointer to the left-channel circular buffer (read-only for visualization).
 * Returns NULL if engine not initialized.
 */
float* granular_get_buffer_ptr_l(void);

/**
 * Get current circular buffer size in samples.
 */
int granular_get_buffer_size(void);
/* Logical window in samples; physical buffer size remains the existing getter. */
int granular_get_history_window(void);

// ═══════════════ Instance-owned API for shared KesshoCore wrappers ═══════════════

KesshoGranularInstance* granular_instance_create(float sample_rate, float buffer_seconds);
KesshoGranularInstance* granular_instance_create_with_history(float sample_rate, float buffer_seconds, int history_model);
void granular_instance_destroy(KesshoGranularInstance* instance);
int granular_instance_reset(KesshoGranularInstance* instance, float sample_rate, float buffer_seconds);

float* granular_instance_get_input_ptr(KesshoGranularInstance* instance);
float* granular_instance_get_output_ptr(KesshoGranularInstance* instance);

void granular_instance_process_block(KesshoGranularInstance* instance, int block_size);
void granular_instance_process_planar(KesshoGranularInstance* instance,
                                      const float* in_l,
                                      const float* in_r,
                                      float* out_l,
                                      float* out_r,
                                      int block_size);
int granular_instance_set_mosaic_controls(KesshoGranularInstance* instance, float time_ms, float activity, float repeats, float shape, float space, int variant);
int granular_instance_set_mosaic_layer_rate(KesshoGranularInstance* instance, int layer, float rate);
int granular_instance_set_form_layers(KesshoGranularInstance* instance,const KesshoFormLayerSettings settings[4]);
int granular_instance_set_form(KesshoGranularInstance* instance,float form);
int granular_instance_set_form_filter(KesshoGranularInstance* instance,float tone);
int granular_instance_set_form_seed(KesshoGranularInstance* instance,uint32_t seed);
int granular_instance_get_form_pre_echo(KesshoGranularInstance* instance,float* left,float* right,int frames);
int granular_instance_has_form_activity(KesshoGranularInstance* instance);
int granular_instance_set_mosaic_echo_overrides(KesshoGranularInstance* instance,int mask,float delay_ms,float amount,float feedback);
void granular_instance_set_enabled(KesshoGranularInstance* instance, int enabled);
void granular_instance_set_freeze(KesshoGranularInstance* instance, int frozen, int with_feedback);
void granular_instance_set_dry_wet(KesshoGranularInstance* instance, float level);
void granular_instance_set_feedback(KesshoGranularInstance* instance, float amount, float lpf_hz);
void granular_instance_set_scale(KesshoGranularInstance* instance, const int* intervals, int count);
void granular_instance_set_chord_bias(KesshoGranularInstance* instance, const int* pitches, int count, float bias);
void granular_instance_set_buffer_size(KesshoGranularInstance* instance, float buffer_seconds);
void granular_instance_set_grain_shape(KesshoGranularInstance* instance, int shape);
void granular_instance_set_bus_diffusion(KesshoGranularInstance* instance, float amount);
void granular_instance_set_timing_randomness(KesshoGranularInstance* instance, float amount);
void granular_instance_set_quality_params(KesshoGranularInstance* instance, int quality, int max_grains,
                                          float spray_macro, float cloud_macro, float pitch_macro);
void granular_instance_set_voice_mode(KesshoGranularInstance* instance, int voice, int enabled, int mode);
void granular_instance_set_voice_position(KesshoGranularInstance* instance, int voice, int slice, float speed,
                                          float scan_rate, int reverse, float pitch, float write_follow);
void granular_instance_set_voice_grain(KesshoGranularInstance* instance, int voice, float density, float grain_size,
                                       float spray, float grain_oct, float attack, float decay);
void granular_instance_set_voice_output(KesshoGranularInstance* instance, int voice, float gain, float pan,
                                        float blur, float stereo_spread);
void granular_instance_set_voice_lfo(KesshoGranularInstance* instance, int voice, float pos_rate, float pos_depth,
                                     float pan_rate, float reverse_rate, float record_rate);
void granular_instance_set_voice_euclid_gated(KesshoGranularInstance* instance, int voice, int gated);
void granular_instance_set_voice_euclid_muted(KesshoGranularInstance* instance, int voice, int muted);
void granular_instance_set_voice_advanced(KesshoGranularInstance* instance, int voice, float position_spray,
                                          float timing_spray, float lookback, float write_guard,
                                          int pitch_mode, float pitch_spread, float pitch_jitter_cents,
                                          float pitch_quantize, float reverse_chance, float bloom, float glide,
                                          int cloud_style, int anchor_pattern, float loop_crossfade_ms);
void granular_instance_set_legacy_params(KesshoGranularInstance* instance, float jitter, float probability,
                                         int pitch_mode, float pitch_spread, int max_grains, float feedback);
void granular_instance_euclid_trigger(KesshoGranularInstance* instance, int voice, float velocity,
                                      int slice_override, float pitch_override, int has_pitch,
                                      int reverse_override, int has_reverse);
void granular_instance_set_random_sequence(KesshoGranularInstance* instance, const float* data, int count);
float granular_instance_get_write_head(KesshoGranularInstance* instance);
void granular_instance_get_voice_positions(KesshoGranularInstance* instance, float* out);
int granular_instance_get_active_grain_count(KesshoGranularInstance* instance);
int granular_instance_get_visual_events(
    KesshoGranularInstance* instance,
    KesshoGranularVisualEvent* out_events,
    int max_events);
float* granular_instance_get_buffer_ptr_l(KesshoGranularInstance* instance);
int granular_instance_get_buffer_size(KesshoGranularInstance* instance);
int granular_instance_get_history_window(KesshoGranularInstance* instance);

#ifdef __cplusplus
}
#endif

#endif // KESSHO_GRANULAR_H
