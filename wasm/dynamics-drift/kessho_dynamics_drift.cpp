#include "kessho_dynamics_drift.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <new>

#include "KesshoCore/ProductSaturationKernel.h"

#ifndef M_PI
#define M_PI 3.14159265358979323846
#endif

namespace {

constexpr int kDelayMaxSamples = 24576;
constexpr float kMinFreq = 8.0f;
constexpr float kDriftFullWetMinDelayS = 0.0030f;
constexpr float kDriftMixedMinDelayS = 0.0105f;
constexpr float kDriftMaxDelayS = 0.075f;

enum ParamIndex {
    P_ACTIVE = 0,
    P_ALLPASS_ACTIVE,
    P_DRY,
    P_WET,
    P_EROSION_MIX,
    P_EROSION_ALIAS,
    P_EROSION_GENERATION,
    P_EROSION_CORROSION,
    P_EROSION_WEAR,
    P_NOISE_GAIN,
    P_JITTER_DEPTH,
    P_RANDOM_DRIFT_FILTER_HZ,
    P_RANDOM_DRIFT_DEPTH,
    P_BASE_DELAY,
    P_SPREAD_DELAY,
    P_RANDOM_DRIFT,
    P_RANDOM_HOLD_RATE_HZ,
    P_RANDOM_HOLD_LAG,
    P_RANDOM_DELAY_DEPTH,
    P_RANDOM_SPREAD_DELAY_DEPTH,
    P_RANDOM_FILTER_DEPTH,
    P_RANDOM_SPREAD_FILTER_DEPTH,
    P_DEPTH,
    P_RATE,
    P_SHALLOW,
    P_ABYSS,
    P_STEREO,
    P_DAMAGE,
    P_MAIN_PAN,
    P_SPREAD_PAN,
    P_MAIN_DELAY_GAIN,
    P_SPREAD_DELAY_GAIN,
    P_WOW_FREQ,
    P_FLUTTER_FREQ,
    P_FLUTTER_RANDOM_DEPTH,
    P_WOW_DEPTH,
    P_FLUTTER_DEPTH,
    P_HIGHPASS_HZ,
    P_HIGHPASS_Q,
    P_ALLPASS_A_HZ,
    P_ALLPASS_A_Q,
    P_ALLPASS_B_HZ,
    P_ALLPASS_B_Q,
    P_HEAD_BUMP_HZ,
    P_HEAD_BUMP_Q,
    P_HEAD_BUMP_GAIN,
    P_DROPOUT_FILTER_HZ,
    P_DROPOUT_DEPTH,
    P_DROPOUT_GAIN,
    P_ENV_FILTER_HZ,
    P_ENV_TO_LOWPASS_GAIN,
    P_ENV_TO_RESONANCE_GAIN,
    P_ENV_TO_WET_GAIN,
    P_LOWPASS_HZ,
    P_LOWPASS_Q,
    P_LOWPASS2_HZ,
    P_LOWPASS2_Q,
    P_COMP_THRESHOLD,
    P_COMP_KNEE,
    P_COMP_RATIO,
    P_COMP_ATTACK,
    P_COMP_RELEASE,
    P_COMP_MAKEUP,
    P_SATURATION,
    P_CORROSION,
    P_MASTER_SAT_ACTIVE,
    P_MASTER_SAT_MODE,
    P_MASTER_SAT_DRIVE,
    P_MASTER_SAT_TONE,
    P_MASTER_SAT_BIAS,
    P_END_COMP_ACTIVE,
    P_END_COMP_THRESHOLD,
    P_END_COMP_KNEE,
    P_END_COMP_RATIO,
    P_END_COMP_ATTACK,
    P_END_COMP_RELEASE,
    P_END_COMP_MAKEUP,
    P_END_COMP_MIX,
    P_END_COMP_DETECTOR_HP_HZ,
    P_END_COMP_DETECTOR_TILT,
    P_END_COMP_AUTO_MAKEUP,
    P_END_COMP_PROGRAM_RELEASE,
    P_DRIFT_QUALITY,
    P_DRIFT_ANTI_COMB,
    P_DRIFT_DIFFUSION,
    P_EROSION_UI_MIX,
    P_EROSION_COLOR_INFLUENCE,
    P_EROSION_MOTION_INFLUENCE,
    P_EROSION_FAILURE_INFLUENCE,
    P_EROSION_QUALITY,
    P_EROSION_EVENT_AMOUNT,
    P_EROSION_PROFILE_AMOUNT,
    P_EROSION_DITHER_AMOUNT,
    P_END_COMP_MODE,
    P_END_COMP_PEAK_BLEND,
    P_END_COMP_CLARITY,
    P_END_COMP_TWO_BAND_AMOUNT,
    P_END_COMP_BAND_SPLIT_HZ,
    P_MASTER_SAT_QUALITY,
};

enum TelemetryIndex {
    T_INPUT_PEAK = 0,
    T_OUTPUT_PEAK,
    T_WET_PEAK,
    T_ENV,
    T_COMP_GR_DB,
    T_DROPOUT_GAIN,
    T_END_INPUT_PEAK,
    T_END_OUTPUT_PEAK,
    T_END_GR_DB,
    T_END_DETECTOR_DB,
    T_DRIFT_COMB_RISK,
    T_DRIFT_MIN_DELAY_MS,
    T_DRIFT_DIFFUSION,
    T_EROSION_EVENT_ENV,
    T_EROSION_EVENT_GAIN_DB,
    T_EROSION_PROFILE_AMOUNT,
    T_END_LOW_GR_DB,
    T_END_HIGH_GR_DB,
    T_END_CLARITY_BOOST_DB,
    T_END_BAND_SPLIT_HZ,
    T_END_COMP_MODE,
    T_MASTER_SAT_OVERSAMPLING_FACTOR,
};

inline float clampf(float value, float lo, float hi) {
    if (!std::isfinite(value)) return lo;
    if (value < lo) return lo;
    if (value > hi) return hi;
    return value;
}

inline float clamp01(float value) {
    return clampf(value, 0.0f, 1.0f);
}

inline float db_to_gain(float db) {
    return std::pow(10.0f, db / 20.0f);
}

inline float gain_to_db(float gain) {
    return 20.0f * std::log10(std::fmax(gain, 1.0e-9f));
}

inline float one_pole_coeff(float hz, float sample_rate) {
    const float safe_hz = clampf(hz, 0.001f, sample_rate * 0.45f);
    return 1.0f - std::exp(-2.0f * static_cast<float>(M_PI) * safe_hz / sample_rate);
}

inline float smooth_coeff(float seconds, float sample_rate, int block_size = 1) {
    const float safe = std::fmax(seconds, 0.0001f);
    return 1.0f - std::exp(-static_cast<float>(block_size) / (safe * sample_rate));
}

struct Biquad {
    float b0 = 1.0f, b1 = 0.0f, b2 = 0.0f, a1 = 0.0f, a2 = 0.0f;
    float z1 = 0.0f, z2 = 0.0f;

    void set(float nb0, float nb1, float nb2, float na0, float na1, float na2) {
        const float inv = std::fabs(na0) > 1.0e-9f ? 1.0f / na0 : 1.0f;
        b0 = nb0 * inv;
        b1 = nb1 * inv;
        b2 = nb2 * inv;
        a1 = na1 * inv;
        a2 = na2 * inv;
    }

    float process(float x) {
        const float y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        if (!std::isfinite(z1)) z1 = 0.0f;
        if (!std::isfinite(z2)) z2 = 0.0f;
        return std::isfinite(y) ? y : 0.0f;
    }
};

void set_lowpass(Biquad& f, float freq, float q, float sr) {
    const float w0 = 2.0f * static_cast<float>(M_PI) * clampf(freq, kMinFreq, sr * 0.45f) / sr;
    const float c = std::cos(w0);
    const float s = std::sin(w0);
    const float alpha = s / (2.0f * clampf(q, 0.05f, 20.0f));
    f.set((1.0f - c) * 0.5f, 1.0f - c, (1.0f - c) * 0.5f, 1.0f + alpha, -2.0f * c, 1.0f - alpha);
}

void set_highpass(Biquad& f, float freq, float q, float sr) {
    const float w0 = 2.0f * static_cast<float>(M_PI) * clampf(freq, kMinFreq, sr * 0.45f) / sr;
    const float c = std::cos(w0);
    const float s = std::sin(w0);
    const float alpha = s / (2.0f * clampf(q, 0.05f, 20.0f));
    f.set((1.0f + c) * 0.5f, -(1.0f + c), (1.0f + c) * 0.5f, 1.0f + alpha, -2.0f * c, 1.0f - alpha);
}

void set_allpass(Biquad& f, float freq, float q, float sr) {
    const float w0 = 2.0f * static_cast<float>(M_PI) * clampf(freq, kMinFreq, sr * 0.45f) / sr;
    const float c = std::cos(w0);
    const float s = std::sin(w0);
    const float alpha = s / (2.0f * clampf(q, 0.05f, 20.0f));
    f.set(1.0f - alpha, -2.0f * c, 1.0f + alpha, 1.0f + alpha, -2.0f * c, 1.0f - alpha);
}

void set_peaking(Biquad& f, float freq, float q, float gain_db, float sr) {
    const float w0 = 2.0f * static_cast<float>(M_PI) * clampf(freq, kMinFreq, sr * 0.45f) / sr;
    const float c = std::cos(w0);
    const float s = std::sin(w0);
    const float a = std::pow(10.0f, clampf(gain_db, -36.0f, 36.0f) / 40.0f);
    const float alpha = s / (2.0f * clampf(q, 0.05f, 20.0f));
    f.set(1.0f + alpha * a, -2.0f * c, 1.0f - alpha * a, 1.0f + alpha / a, -2.0f * c, 1.0f - alpha / a);
}

struct DynamicsDriftState {
    float sample_rate = 44100.0f;
    int delay_size = 8192;
    int write_pos = 0;
    unsigned int rng = 0x6d2b79f5u;
    long long sample_clock = 0;
    int master_only = 0;

#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
    unsigned long long test_wet_work_frames = 0;
    unsigned long long test_master_skipped_wet_frames = 0;
#endif

    float input[KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE * 2] = {0.0f};
    float output[KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE * 2] = {0.0f};
    float param_buffer[KESSHO_DYNAMICS_DRIFT_PARAM_COUNT] = {0.0f};
    float telemetry[KESSHO_DYNAMICS_DRIFT_TELEMETRY_COUNT] = {0.0f};
    float target[KESSHO_DYNAMICS_DRIFT_PARAM_COUNT] = {0.0f};
    float current[KESSHO_DYNAMICS_DRIFT_PARAM_COUNT] = {0.0f};
    int params_initialized = 0;

    float main_delay[kDelayMaxSamples] = {0.0f};

    Biquad hp_l, hp_r;
    Biquad ap_a_l, ap_a_r;
    Biquad ap_b_l, ap_b_r;
    Biquad head_l, head_r;
    Biquad lp_l, lp_r;
    Biquad lp2_l, lp2_r;
    float static_filter_cache[9] = {0.0f};
    int static_filters_initialized = 0;

    float wow_phase = 0.0f;
    float flutter_phase = 0.0f;
    float lpg_env = 0.0f;
    float env = 0.0f;
    float compressor_gain = 1.0f;
    kessho::product::saturation::State master_sat_state_l{};
    kessho::product::saturation::State master_sat_state_r{};
    float end_comp_gain = 1.0f;
    float end_rms = 0.0f;
    float end_hp_rms = 0.0f;
    Biquad end_detector_hp_l, end_detector_hp_r;
    float end_detector_hp_cache = -1.0f;
    Biquad clarity_hp_l, clarity_hp_r;
    float clarity_gain = 1.0f;
    float clarity_hp_cache = -1.0f;
    float two_band_low_l = 0.0f;
    float two_band_low_r = 0.0f;
    float two_band_low_gain = 1.0f;
    float two_band_high_gain = 1.0f;
    float noise_lp_l = 0.0f;
    float noise_lp_r = 0.0f;
    float drift_noise = 0.0f;
    float wow_wander = 0.0f;
    float wow_wander_slow = 0.0f;
    float dropout_noise = 0.0f;

    float hold_main = 0.0f;
    float hold_spread = 0.0f;
    float hold_main_target = 0.0f;
    float hold_spread_target = 0.0f;
    long long next_hold_sample = 0;
    float water_cv_main = 0.0f;
    float water_cv_spread = 0.0f;
    float water_cv_main_target = 0.0f;
    float water_cv_spread_target = 0.0f;
    long long next_water_cv_sample = 0;

    float erosion_held[2] = {0.0f, 0.0f};
    float erosion_phase[2] = {1.0f, 1.0f};
    float erosion_lp[2] = {0.0f, 0.0f};
    float media_event_env = 0.0f;
    float media_event_target = 0.0f;
    float media_event_lp_l = 0.0f;
    float media_event_lp_r = 0.0f;
    float media_event_gain_db = 0.0f;
    int media_event_samples_left = 0;
    Biquad media_body_l, media_body_r;
    Biquad media_notch_l, media_notch_r;
};

DynamicsDriftState g_default;
thread_local DynamicsDriftState* g_current = &g_default;

DynamicsDriftState& dynamics_drift_current_state() {
    return *g_current;
}

struct ScopedDynamicsDriftState {
    explicit ScopedDynamicsDriftState(DynamicsDriftState& next) : previous(g_current) {
        g_current = &next;
    }

    ~ScopedDynamicsDriftState() {
        g_current = previous;
    }

    DynamicsDriftState* previous;
};

#define g dynamics_drift_current_state()

void init_dynamics_drift_state(DynamicsDriftState& state, float sample_rate, int master_only = 0) {
    std::memset(&state, 0, sizeof(state));
    state.sample_rate = std::isfinite(sample_rate) && sample_rate > 1000.0f ? sample_rate : 44100.0f;
    state.delay_size = static_cast<int>(std::fmin(static_cast<float>(kDelayMaxSamples), state.sample_rate * 0.12f));
    if (state.delay_size < 512) state.delay_size = 512;
    state.erosion_phase[0] = 1.0f;
    state.erosion_phase[1] = 1.0f;
    state.compressor_gain = 1.0f;
    state.end_comp_gain = 1.0f;
    state.end_detector_hp_cache = -1.0f;
    state.clarity_gain = 1.0f;
    state.clarity_hp_cache = -1.0f;
    state.two_band_low_gain = 1.0f;
    state.two_band_high_gain = 1.0f;
    state.rng = 0x9e3779b9u ^ static_cast<unsigned int>(state.sample_rate);
    state.master_only = master_only != 0 ? 1 : 0;
}

float rand01() {
    unsigned int t = (g.rng += 0x6d2b79f5u);
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + ((t ^ (t >> 7)) * (t | 61u));
    return static_cast<float>((t ^ (t >> 14)) & 0x00ffffffu) / 16777216.0f;
}

float rand_bipolar() {
    return rand01() * 2.0f - 1.0f;
}

float read_delay(const float* delay, float delay_samples) {
    float read = static_cast<float>(g.write_pos) - delay_samples;
    while (read < 0.0f) read += static_cast<float>(g.delay_size);
    while (read >= static_cast<float>(g.delay_size)) read -= static_cast<float>(g.delay_size);
    const int i0 = static_cast<int>(read);
    const int i1 = i0 + 1 == g.delay_size ? 0 : i0 + 1;
    const float frac = read - static_cast<float>(i0);
    return delay[i0] + (delay[i1] - delay[i0]) * frac;
}

float read_delay_cubic(const float* delay, float delay_samples) {
    float read = static_cast<float>(g.write_pos) - delay_samples;
    while (read < 0.0f) read += static_cast<float>(g.delay_size);
    while (read >= static_cast<float>(g.delay_size)) read -= static_cast<float>(g.delay_size);

    const int i1 = static_cast<int>(read);
    const float t = read - static_cast<float>(i1);
    const int i0 = i1 == 0 ? g.delay_size - 1 : i1 - 1;
    const int i2 = i1 + 1 == g.delay_size ? 0 : i1 + 1;
    const int i3 = i1 + 2 >= g.delay_size ? i1 + 2 - g.delay_size : i1 + 2;

    const float y0 = delay[i0];
    const float y1 = delay[i1];
    const float y2 = delay[i2];
    const float y3 = delay[i3];
    const float c0 = y1;
    const float c1 = 0.5f * (y2 - y0);
    const float c2 = y0 - 2.5f * y1 + 2.0f * y2 - 0.5f * y3;
    const float c3 = 0.5f * (y3 - y0) + 1.5f * (y1 - y2);
    return ((c3 * t + c2) * t + c1) * t + c0;
}

void pan_mono(float x, float pan, float& l, float& r) {
    const float p = clampf(pan, -1.0f, 1.0f);
    const float angle = (p + 1.0f) * static_cast<float>(M_PI) * 0.25f;
    l = x * std::cos(angle);
    r = x * std::sin(angle);
}

float saturate_drift(float x, float amount, float corrosion) {
    const float sat = clamp01(amount);
    const float rust = clamp01(corrosion);
    if (sat <= 0.0001f && rust <= 0.0001f) return x;
    const float drive = 1.0f + sat * 7.0f + rust * 5.0f;
    const float fold = rust * 0.34f;
    const float crush = rust * 0.16f;
    const float shaped = std::tanh(x * drive);
    const float folded = std::sin((x + shaped * 0.25f) * static_cast<float>(M_PI) * (1.5f + drive * 0.4f));
    float y = shaped * (1.0f - fold) + folded * fold;
    if (crush > 0.001f) {
        const float steps = 96.0f - rust * 72.0f;
        const float quantized = std::round(y * steps) / steps;
        y = y * (1.0f - crush) + quantized * crush;
    }
    return clampf(y, -1.0f, 1.0f);
}

void process_master_saturation(float& l, float& r, const float* p) {
    if (p[P_MASTER_SAT_ACTIVE] < 0.5f) return;
    const float drive = clamp01(p[P_MASTER_SAT_DRIVE]);
    if (drive <= 0.0001f) return;
    const kessho::product::saturation::Params params{
        static_cast<uint32_t>(clampf(std::round(p[P_MASTER_SAT_MODE]), 0.0f, 4.0f)),
        static_cast<uint32_t>(clampf(p[P_MASTER_SAT_QUALITY], 0.0f, 2.0f)),
        drive,
        clamp01(p[P_MASTER_SAT_TONE]),
        clamp01(p[P_MASTER_SAT_BIAS])};
    const uint32_t factor = kessho::product::saturation::oversamplingFactor(params);
    g.telemetry[T_MASTER_SAT_OVERSAMPLING_FACTOR] = std::fmax(
        g.telemetry[T_MASTER_SAT_OVERSAMPLING_FACTOR],
        static_cast<float>(factor)
    );
    const float in_l = l;
    const float in_r = r;

    l = kessho::product::saturation::process(in_l, params, g.master_sat_state_l, g.sample_rate);
    r = kessho::product::saturation::process(in_r, params, g.master_sat_state_r, g.sample_rate);
}

struct MasterChainPrepared {
    float end_rms_coeff = 0.0f;
    float end_makeup = 1.0f;
    float clarity_attack_coeff = 0.0f;
    float clarity_release_coeff = 0.0f;
    float two_band_split_alpha = 0.0f;
    float two_band_low_attack_coeff = 0.0f;
    float two_band_low_release_coeff = 0.0f;
    float two_band_high_attack_coeff = 0.0f;
    float two_band_high_release_coeff = 0.0f;
    float two_band_high_makeup = 1.0f;
};

MasterChainPrepared prepare_master_chain(const float* p) {
    MasterChainPrepared prepared;
    const bool end_chain_active = !(p[P_END_COMP_ACTIVE] < 0.5f || p[P_END_COMP_MIX] <= 0.0001f);
    if (end_chain_active) {
        prepared.end_rms_coeff = smooth_coeff(0.010f, g.sample_rate);
        const float auto_makeup_db = std::fmax(
            0.0f,
            (-p[P_END_COMP_THRESHOLD] - 12.0f) *
                (1.0f - 1.0f / std::fmax(1.0f, p[P_END_COMP_RATIO])) * 0.34f);
        prepared.end_makeup =
            p[P_END_COMP_MAKEUP] * db_to_gain(auto_makeup_db * clamp01(p[P_END_COMP_AUTO_MAKEUP]));
    }

    const float clarity_amount = clamp01(p[P_END_COMP_CLARITY]);
    if (clarity_amount > 0.0001f) {
        prepared.clarity_attack_coeff = smooth_coeff(0.026f, g.sample_rate);
        prepared.clarity_release_coeff = smooth_coeff(0.160f, g.sample_rate);
    }

    const int mode = static_cast<int>(std::round(p[P_END_COMP_MODE]));
    const float amount = clamp01(p[P_END_COMP_TWO_BAND_AMOUNT]);
    if (mode == 4 && amount > 0.001f) {
        const float split_hz = clampf(p[P_END_COMP_BAND_SPLIT_HZ], 90.0f, 320.0f);
        prepared.two_band_split_alpha = one_pole_coeff(split_hz, g.sample_rate);
        prepared.two_band_low_attack_coeff = smooth_coeff(0.032f, g.sample_rate);
        prepared.two_band_low_release_coeff = smooth_coeff(0.220f, g.sample_rate);
        prepared.two_band_high_attack_coeff = smooth_coeff(0.014f, g.sample_rate);
        prepared.two_band_high_release_coeff = smooth_coeff(0.120f, g.sample_rate);
        prepared.two_band_high_makeup = db_to_gain(1.2f * clarity_amount);
    }
    return prepared;
}

void update_end_detector_filter(const float* p) {
    const float hp_hz = clampf(p[P_END_COMP_DETECTOR_HP_HZ], 8.0f, g.sample_rate * 0.35f);
    if (std::fabs(hp_hz - g.end_detector_hp_cache) <= 0.05f) return;
    g.end_detector_hp_cache = hp_hz;
    set_highpass(g.end_detector_hp_l, hp_hz, 0.707f, g.sample_rate);
    set_highpass(g.end_detector_hp_r, hp_hz, 0.707f, g.sample_rate);
}

float compute_compressor_gain_db(float level_db, float threshold, float knee, float ratio) {
    const float safe_ratio = std::fmax(1.0f, ratio);
    const float safe_knee = std::fmax(0.0f, knee);
    const float over = level_db - threshold;
    float compressed_db = level_db;
    if (safe_knee > 0.0001f && over > -safe_knee * 0.5f && over < safe_knee * 0.5f) {
        const float x = over + safe_knee * 0.5f;
        compressed_db = level_db + (1.0f / safe_ratio - 1.0f) * x * x / (2.0f * safe_knee);
    } else if (over >= safe_knee * 0.5f) {
        compressed_db = threshold + over / safe_ratio;
    }
    return compressed_db - level_db;
}

void process_end_chain(
    float& l,
    float& r,
    const float* p,
    float attack_coeff,
    const MasterChainPrepared& prepared) {
    if (p[P_END_COMP_ACTIVE] < 0.5f || p[P_END_COMP_MIX] <= 0.0001f) return;
    update_end_detector_filter(p);
    const float dry_l = l;
    const float dry_r = r;
    const float raw_peak = std::fmax(std::fabs(l), std::fabs(r));
    g.telemetry[T_END_INPUT_PEAK] = std::fmax(g.telemetry[T_END_INPUT_PEAK], raw_peak);
    const float hp_l = g.end_detector_hp_l.process(l);
    const float hp_r = g.end_detector_hp_r.process(r);
    const float hp_peak = std::fmax(std::fabs(hp_l), std::fabs(hp_r));

    const float rms_coeff = prepared.end_rms_coeff;
    g.end_rms += (raw_peak * raw_peak - g.end_rms) * rms_coeff;
    g.end_hp_rms += (hp_peak * hp_peak - g.end_hp_rms) * rms_coeff;
    const float raw_rms = std::sqrt(std::fmax(g.end_rms, 1.0e-12f));
    const float hp_rms = std::sqrt(std::fmax(g.end_hp_rms, 1.0e-12f));
    const float peak_blend = clamp01(p[P_END_COMP_PEAK_BLEND]);
    const float raw_level = raw_rms + (raw_peak - raw_rms) * peak_blend;
    const float hp_level = hp_rms + (hp_peak - hp_rms) * peak_blend;
    const float detector_tilt = clamp01(p[P_END_COMP_DETECTOR_TILT]);
    const float detector_level = raw_level * (1.0f - detector_tilt) + hp_level * detector_tilt;
    const float level_db = gain_to_db(detector_level);
    g.telemetry[T_END_DETECTOR_DB] = std::fmax(g.telemetry[T_END_DETECTOR_DB], level_db);
    const float target_gain_db = compute_compressor_gain_db(
        level_db,
        p[P_END_COMP_THRESHOLD],
        p[P_END_COMP_KNEE],
        p[P_END_COMP_RATIO]
    );
    const float target_gain = db_to_gain(target_gain_db);
    const float current_reduction_db = -gain_to_db(std::fmin(1.0f, g.end_comp_gain));
    const float release_scale = clampf(
        1.0f + p[P_END_COMP_PROGRAM_RELEASE] * (current_reduction_db / 12.0f - 0.45f),
        0.45f,
        2.4f
    );
    const float release_coeff = smooth_coeff(p[P_END_COMP_RELEASE] * release_scale, g.sample_rate);
    const float coeff = target_gain < g.end_comp_gain ? attack_coeff : release_coeff;
    g.end_comp_gain += (target_gain - g.end_comp_gain) * coeff;
    g.telemetry[T_END_GR_DB] = std::fmax(g.telemetry[T_END_GR_DB], -gain_to_db(std::fmin(1.0f, g.end_comp_gain)));

    const float wet_l = dry_l * g.end_comp_gain * prepared.end_makeup;
    const float wet_r = dry_r * g.end_comp_gain * prepared.end_makeup;
    const float mix = clamp01(p[P_END_COMP_MIX]);
    l = dry_l + (wet_l - dry_l) * mix;
    r = dry_r + (wet_r - dry_r) * mix;
    g.telemetry[T_END_OUTPUT_PEAK] = std::fmax(g.telemetry[T_END_OUTPUT_PEAK], std::fmax(std::fabs(l), std::fabs(r)));
}

void update_clarity_filter() {
    constexpr float clarity_hz = 2800.0f;
    if (std::fabs(clarity_hz - g.clarity_hp_cache) <= 0.05f) return;
    g.clarity_hp_cache = clarity_hz;
    set_highpass(g.clarity_hp_l, clarity_hz, 0.707f, g.sample_rate);
    set_highpass(g.clarity_hp_r, clarity_hz, 0.707f, g.sample_rate);
}

void process_clarity_lift(
    float& l,
    float& r,
    const float* p,
    const MasterChainPrepared& prepared) {
    const float amount = clamp01(p[P_END_COMP_CLARITY]);
    if (amount <= 0.0001f) {
        g.telemetry[T_END_CLARITY_BOOST_DB] = 0.0f;
        return;
    }

    update_clarity_filter();
    const float high_l = g.clarity_hp_l.process(l);
    const float high_r = g.clarity_hp_r.process(r);
    const float high_level = std::fmax(std::fabs(high_l), std::fabs(high_r));
    const float high_db = gain_to_db(high_level);
    const float gate = clamp01((high_db + 66.0f) / 18.0f);
    const float under_db = clampf(-34.0f - high_db, 0.0f, 24.0f);
    const float boost_db = std::min(5.0f, under_db * 0.32f) * amount * gate;
    const float target = db_to_gain(boost_db);
    const float attack = prepared.clarity_attack_coeff;
    const float release = prepared.clarity_release_coeff;
    const float coeff = target > g.clarity_gain ? attack : release;
    g.clarity_gain += (target - g.clarity_gain) * coeff;
    const float add = (g.clarity_gain - 1.0f) * 0.58f;
    l += high_l * add;
    r += high_r * add;
    g.telemetry[T_END_CLARITY_BOOST_DB] = std::fmax(g.telemetry[T_END_CLARITY_BOOST_DB], boost_db);
}

void process_two_band_clarity_comp(
    float& l,
    float& r,
    const float* p,
    const MasterChainPrepared& prepared) {
    const int mode = static_cast<int>(std::round(p[P_END_COMP_MODE]));
    const float amount = clamp01(p[P_END_COMP_TWO_BAND_AMOUNT]);
    if (mode != 4 || amount <= 0.001f) {
        g.telemetry[T_END_LOW_GR_DB] = 0.0f;
        g.telemetry[T_END_HIGH_GR_DB] = 0.0f;
        return;
    }

    const float split_alpha = prepared.two_band_split_alpha;
    g.two_band_low_l += (l - g.two_band_low_l) * split_alpha;
    g.two_band_low_r += (r - g.two_band_low_r) * split_alpha;

    const float low_l = g.two_band_low_l;
    const float low_r = g.two_band_low_r;
    const float high_l = l - low_l;
    const float high_r = r - low_r;
    const float low_level = std::fmax(std::fabs(low_l), std::fabs(low_r));
    const float high_level = std::fmax(std::fabs(high_l), std::fabs(high_r));

    const float low_gr_db = compute_compressor_gain_db(gain_to_db(low_level), -24.0f, 6.0f, 2.6f);
    const float high_gr_db = compute_compressor_gain_db(gain_to_db(high_level), -28.0f, 8.0f, 1.45f);
    const float low_target = db_to_gain(low_gr_db);
    const float high_target = db_to_gain(high_gr_db);
    g.two_band_low_gain +=
        (low_target - g.two_band_low_gain) *
        (low_target < g.two_band_low_gain
             ? prepared.two_band_low_attack_coeff
             : prepared.two_band_low_release_coeff);
    g.two_band_high_gain +=
        (high_target - g.two_band_high_gain) *
        (high_target < g.two_band_high_gain
             ? prepared.two_band_high_attack_coeff
             : prepared.two_band_high_release_coeff);

    const float high_makeup = prepared.two_band_high_makeup;
    const float wet_l = low_l * g.two_band_low_gain + high_l * g.two_band_high_gain * high_makeup;
    const float wet_r = low_r * g.two_band_low_gain + high_r * g.two_band_high_gain * high_makeup;
    const float mix = clamp01(p[P_END_COMP_MIX]) * 0.78f * amount;
    l = l + (wet_l - l) * mix;
    r = r + (wet_r - r) * mix;

    g.telemetry[T_END_LOW_GR_DB] = std::fmax(g.telemetry[T_END_LOW_GR_DB], -low_gr_db);
    g.telemetry[T_END_HIGH_GR_DB] = std::fmax(g.telemetry[T_END_HIGH_GR_DB], -high_gr_db);
}

struct ErosionPrepared {
    float mix, wear, alpha, rate_ratio, quant_steps, fold, inv_fold_tanh, shaper_trim, dither_amt, wet_lift;
    bool clean_media_path;
};
ErosionPrepared prepare_erosion(float mix, float alias, float generation, float corrosion, float wear, float dither_amount) {
    ErosionPrepared e{}; e.mix=mix; e.wear=wear;
    if (mix <= 0.0001f) return e;
    const float alias_focus = std::pow(clamp01(alias), 1.35f);
    const float destructive = clamp01(alias_focus * (0.6f + corrosion * 0.55f));
    const float damage = clamp01(alias_focus * 0.34f + generation * 0.2f + corrosion * 0.14f);
    const bool clean_media_path = alias_focus <= 0.0001f && generation <= 0.0001f && corrosion <= 0.0001f;
    const float cutoff = std::fmax(1500.0f, g.sample_rate * 0.45f * (1.0f - wear * 0.46f - generation * 0.24f - corrosion * 0.1f));
    const float alpha = std::fmin(1.0f, 1.0f - std::exp((-2.0f * static_cast<float>(M_PI) * cutoff) / g.sample_rate));

    e.clean_media_path=clean_media_path; e.alpha=alpha;
    if (clean_media_path) return e;
    const float rate_ratio = std::fmax(0.2f, 1.0f / (1.0f + alias_focus * 3.2f + generation * 0.7f + corrosion * 0.55f));
    const float bit_depth = std::fmax(9.0f, 16.0f - alias_focus * 3.2f - generation * 1.1f - corrosion * 1.1f);
    const float quant_steps = std::fmax(8.0f, std::pow(2.0f, bit_depth));
    const float fold = 1.0f + corrosion * 0.58f + generation * 0.2f + destructive * 0.34f;
    const float inv_fold_tanh = 1.0f / std::fmax(1.0e-6f, std::tanh(fold));
    const float shaper_trim = 1.0f / (1.0f + (fold - 1.0f) * (0.52f + mix * 0.22f) + destructive * 0.18f + damage * 0.12f);

    const float lsb = 1.0f / quant_steps;
    const float dither_amt =
        lsb *
        clamp01(dither_amount) *
        (0.18f + generation * 0.42f + corrosion * 0.20f) *
        (1.0f - destructive * 0.35f);
    e.rate_ratio=rate_ratio; e.quant_steps=quant_steps; e.fold=fold; e.inv_fold_tanh=inv_fold_tanh; e.shaper_trim=shaper_trim; e.dither_amt=dither_amt;
    e.wet_lift=0.08f + damage * 0.18f + destructive * 0.18f; return e;
}
float erosion_sample(float dry, int channel, float dither_noise, const ErosionPrepared& e) {
    const float mix=e.mix, wear=e.wear, alpha=e.alpha;
    if (mix <= 0.0001f) return dry;
    if (e.clean_media_path) {
        if (wear <= 0.0001f) {
            g.erosion_held[channel] = dry;
            g.erosion_lp[channel] = dry;
            return dry;
        }
        const float lp = g.erosion_lp[channel] + (dry - g.erosion_lp[channel]) * alpha;
        g.erosion_held[channel] = dry;
        g.erosion_lp[channel] = lp;
        return dry + (lp - dry) * mix;
    }

    float held = g.erosion_held[channel];
    float phase = g.erosion_phase[channel] + e.rate_ratio;
    if (phase >= 1.0f) {
        phase -= std::floor(phase);
        held = dry;
    }
    float wet = std::round((held + dither_noise * e.dither_amt) * e.quant_steps) / e.quant_steps;
    wet = std::tanh(wet * e.fold) * e.inv_fold_tanh * e.shaper_trim;
    float lp = g.erosion_lp[channel] + (wet - g.erosion_lp[channel]) * alpha;
    wet = lp + (wet - lp) * e.wet_lift;

    g.erosion_held[channel] = held;
    g.erosion_phase[channel] = phase;
    g.erosion_lp[channel] = lp;
    return dry + (wet - dry) * mix;
}

void process_media_event(float& wet_l, float& wet_r, const float* p) {
    const bool use_media_events = p[P_EROSION_QUALITY] >= 1.0f && p[P_EROSION_EVENT_AMOUNT] > 0.001f;
    const float event_amount = use_media_events
        ? clamp01(
              p[P_EROSION_FAILURE_INFLUENCE] *
              clamp01(p[P_EROSION_EVENT_AMOUNT]) *
              (0.35f +
               p[P_EROSION_CORROSION] * 0.35f +
               p[P_EROSION_GENERATION] * 0.20f +
               p[P_EROSION_WEAR] * 0.10f))
        : 0.0f;

    if (event_amount <= 0.0001f) {
        const float release = smooth_coeff(0.070f, g.sample_rate);
        g.media_event_env += (0.0f - g.media_event_env) * release;
        g.media_event_gain_db = 0.0f;
        return;
    }

    const float event_rate_hz = 0.015f + event_amount * 1.15f;
    if (g.media_event_samples_left <= 0 && rand01() < event_rate_hz / g.sample_rate) {
        const float dur_s = 0.035f + rand01() * 0.145f;
        g.media_event_samples_left = static_cast<int>(dur_s * g.sample_rate);
        g.media_event_target = 0.35f + rand01() * 0.65f;
    }

    if (g.media_event_samples_left > 0) {
        g.media_event_samples_left--;
        const float attack = smooth_coeff(0.004f, g.sample_rate);
        g.media_event_env += (g.media_event_target - g.media_event_env) * attack;
    } else {
        const float release = smooth_coeff(0.070f, g.sample_rate);
        g.media_event_env += (0.0f - g.media_event_env) * release;
    }

    const float e = clamp01(g.media_event_env);
    if (e <= 0.0001f) {
        g.media_event_gain_db = 0.0f;
        return;
    }

    const float event_gain_db = -e * (2.0f + event_amount * 10.0f);
    const float event_gain = db_to_gain(event_gain_db);
    const float event_cutoff =
        650.0f + (1.0f - e) * 5200.0f + (1.0f - event_amount) * 2400.0f;
    const float event_alpha = one_pole_coeff(event_cutoff, g.sample_rate);
    g.media_event_lp_l += (wet_l - g.media_event_lp_l) * event_alpha;
    g.media_event_lp_r += (wet_r - g.media_event_lp_r) * event_alpha;

    const float filter_mix = e * (0.25f + event_amount * 0.50f);
    wet_l = (wet_l + (g.media_event_lp_l - wet_l) * filter_mix) * event_gain;
    wet_r = (wet_r + (g.media_event_lp_r - wet_r) * filter_mix) * event_gain;
    g.media_event_gain_db = event_gain_db;
}

void update_media_profile_filters(const float* p) {
    const float media = clamp01(p[P_EROSION_COLOR_INFLUENCE]) * clamp01(p[P_EROSION_PROFILE_AMOUNT]);
    const float failure = clamp01(p[P_EROSION_FAILURE_INFLUENCE]);
    const float gen = clamp01(p[P_EROSION_GENERATION]);
    const float wear = clamp01(p[P_EROSION_WEAR]);
    const float cor = clamp01(p[P_EROSION_CORROSION]);

    const float notch_freq = 2600.0f + gen * 1400.0f + cor * 900.0f;
    const float notch_q = 0.65f + wear * 1.25f;
    const float notch_gain_db = -media * (0.8f + gen * 2.4f + failure * cor * 1.6f);
    set_peaking(g.media_notch_l, notch_freq, notch_q, notch_gain_db, g.sample_rate);
    set_peaking(g.media_notch_r, notch_freq, notch_q, notch_gain_db, g.sample_rate);

    const float body_freq = 180.0f + wear * 120.0f;
    const float body_q = 0.55f + wear * 0.45f;
    const float body_gain_db = media * (0.4f + wear * 1.2f) - failure * cor * 0.8f;
    set_peaking(g.media_body_l, body_freq, body_q, body_gain_db, g.sample_rate);
    set_peaking(g.media_body_r, body_freq, body_q, body_gain_db, g.sample_rate);
}

void update_random_hold(const float* p) {
    const float hold_amount = clamp01(
        p[P_RANDOM_DRIFT] +
        p[P_DEPTH] * (0.26f + p[P_SHALLOW] * 0.24f + p[P_ABYSS] * 0.18f) +
        p[P_RATE] * 0.08f +
        p[P_DAMAGE] * 0.22f
    );
    if (hold_amount <= 0.0001f) {
        g.hold_main_target = 0.0f;
        g.hold_spread_target = 0.0f;
        g.next_hold_sample = 0;
        return;
    }
    if (g.next_hold_sample > g.sample_clock) return;

    auto next_hold = [](float previous) {
        float next = rand_bipolar();
        if (std::fabs(next - previous) < 0.28f) next += next >= previous ? 0.4f : -0.4f;
        return clampf(next, -1.0f, 1.0f);
    };
    const float main_target = next_hold(g.hold_main_target);
    float spread_target = clampf(
        main_target * (0.58f + rand01() * 0.24f) +
        (rand01() - 0.5f) * (0.28f + p[P_STEREO] * 0.32f),
        -1.0f,
        1.0f
    );
    if (std::fabs(spread_target - g.hold_spread_target) < 0.18f) {
        spread_target = clampf(spread_target + (spread_target >= g.hold_spread_target ? 0.24f : -0.24f), -1.0f, 1.0f);
    }

    const float clock_hz = p[P_RANDOM_HOLD_RATE_HZ] + p[P_DAMAGE] * 0.18f + p[P_RATE] * 0.12f;
    const float interval = std::fmax(0.18f, 1.0f / std::fmax(0.12f, clock_hz));
    g.hold_main_target = main_target;
    g.hold_spread_target = spread_target;
    g.next_hold_sample = g.sample_clock + static_cast<long long>(interval * (0.45f + rand01() * 1.25f + std::fabs(main_target) * 0.15f) * g.sample_rate);
}

void update_water_cv(const float* p) {
    const float water = clamp01(p[P_SHALLOW] + p[P_ABYSS]);
    if (water <= 0.0001f || p[P_RANDOM_DRIFT] <= 0.0001f) {
        g.water_cv_main_target = 0.0f;
        g.water_cv_spread_target = 0.0f;
        g.next_water_cv_sample = 0;
        return;
    }
    if (g.next_water_cv_sample > g.sample_clock) return;

    auto next_cv = [](float previous, float min_delta) {
        float next = rand_bipolar();
        if (std::fabs(next - previous) < min_delta) {
            next += next >= previous ? min_delta * 1.35f : -min_delta * 1.35f;
        }
        return clampf(next, -1.0f, 1.0f);
    };

    const float main_target = next_cv(g.water_cv_main_target, 0.28f + p[P_SHALLOW] * 0.06f + p[P_ABYSS] * 0.1f);
    const float spread_target = clampf(
        main_target * (0.48f + rand01() * 0.24f + p[P_ABYSS] * 0.16f) +
        rand_bipolar() * (0.4f + p[P_SHALLOW] * 0.32f + p[P_ABYSS] * 0.12f + p[P_STEREO] * 0.18f),
        -1.0f,
        1.0f
    );

    const float clock_hz = std::fmax(
        0.05f,
        p[P_RANDOM_HOLD_RATE_HZ] * (0.96f + p[P_SHALLOW] * 0.38f + p[P_ABYSS] * 0.26f) +
        p[P_RATE] * (0.06f + p[P_SHALLOW] * 0.18f + p[P_ABYSS] * 0.12f)
    );
    const float interval = 1.0f / clock_hz;
    g.water_cv_main_target = main_target;
    g.water_cv_spread_target = spread_target;
    g.next_water_cv_sample = g.sample_clock + static_cast<long long>(
        interval * (0.68f + rand01() * 0.86f + std::fabs(main_target) * 0.16f) * g.sample_rate
    );
}

inline bool differs(float a, float b, float epsilon = 1.0e-5f) {
    return std::fabs(a - b) > epsilon;
}

void update_static_filters(const float* p) {
    const float values[9] = {
        p[P_HIGHPASS_HZ],
        p[P_HIGHPASS_Q],
        p[P_ALLPASS_A_HZ],
        p[P_ALLPASS_A_Q],
        p[P_ALLPASS_B_HZ],
        p[P_ALLPASS_B_Q],
        p[P_HEAD_BUMP_HZ],
        p[P_HEAD_BUMP_Q],
        p[P_HEAD_BUMP_GAIN],
    };

    bool dirty = g.static_filters_initialized == 0;
    for (int i = 0; i < 9 && !dirty; ++i) {
        dirty = differs(values[i], g.static_filter_cache[i]);
    }
    if (!dirty) return;

    for (int i = 0; i < 9; ++i) g.static_filter_cache[i] = values[i];
    g.static_filters_initialized = 1;

    set_highpass(g.hp_l, p[P_HIGHPASS_HZ], p[P_HIGHPASS_Q], g.sample_rate);
    set_highpass(g.hp_r, p[P_HIGHPASS_HZ], p[P_HIGHPASS_Q], g.sample_rate);
    set_allpass(g.ap_a_l, p[P_ALLPASS_A_HZ], p[P_ALLPASS_A_Q], g.sample_rate);
    set_allpass(g.ap_a_r, p[P_ALLPASS_A_HZ], p[P_ALLPASS_A_Q], g.sample_rate);
    set_allpass(g.ap_b_l, p[P_ALLPASS_B_HZ], p[P_ALLPASS_B_Q], g.sample_rate);
    set_allpass(g.ap_b_r, p[P_ALLPASS_B_HZ], p[P_ALLPASS_B_Q], g.sample_rate);
    set_peaking(g.head_l, p[P_HEAD_BUMP_HZ], p[P_HEAD_BUMP_Q], p[P_HEAD_BUMP_GAIN], g.sample_rate);
    set_peaking(g.head_r, p[P_HEAD_BUMP_HZ], p[P_HEAD_BUMP_Q], p[P_HEAD_BUMP_GAIN], g.sample_rate);
}

void update_modulated_filters(const float* p) {
    const float water = clamp01(p[P_SHALLOW] + p[P_ABYSS]);
    const float water_main_cv = g.water_cv_main * water;
    const float water_spread_cv = g.water_cv_spread * water;
    const float random_filter_scale = clampf(1.0f - p[P_ABYSS] * 0.42f - p[P_SHALLOW] * 0.14f, 0.22f, 1.0f);
    const float random_filter_spread_scale = clampf(1.0f - p[P_ABYSS] * 0.36f - p[P_SHALLOW] * 0.1f, 0.28f, 1.0f);
    const float water_filter_main =
        water_main_cv * (24.0f + p[P_DEPTH] * (210.0f + p[P_SHALLOW] * 60.0f + p[P_ABYSS] * 40.0f));
    const float water_filter_spread =
        water_spread_cv * (34.0f + p[P_DEPTH] * (260.0f + p[P_SHALLOW] * 70.0f + p[P_ABYSS] * 50.0f));
    const float water_q = std::fmax(0.0f, g.water_cv_main) * (
        p[P_SHALLOW] * (0.04f + p[P_DEPTH] * 0.12f) +
        p[P_ABYSS] * (0.03f + p[P_DEPTH] * 0.08f)
    );
    const float env_lp_raw = p[P_LOWPASS_HZ] + g.env * p[P_ENV_TO_LOWPASS_GAIN] + g.hold_main * p[P_RANDOM_FILTER_DEPTH] * random_filter_scale + water_filter_main;
    const float env_lp2_raw = p[P_LOWPASS2_HZ] + g.env * p[P_ENV_TO_LOWPASS_GAIN] + g.hold_spread * p[P_RANDOM_SPREAD_FILTER_DEPTH] * random_filter_spread_scale + water_filter_spread;
    const float env_lp = std::fmax(env_lp_raw, p[P_LOWPASS_HZ]);
    const float env_lp2 = std::fmax(env_lp2_raw, p[P_LOWPASS2_HZ]);
    const float env_q = g.env * p[P_ENV_TO_RESONANCE_GAIN];
    set_lowpass(g.lp_l, env_lp, p[P_LOWPASS_Q] + env_q + water_q, g.sample_rate);
    set_lowpass(g.lp_r, env_lp, p[P_LOWPASS_Q] + env_q + water_q, g.sample_rate);
    set_lowpass(g.lp2_l, env_lp2, p[P_LOWPASS2_Q] + env_q + water_q * 0.65f, g.sample_rate);
    set_lowpass(g.lp2_r, env_lp2, p[P_LOWPASS2_Q] + env_q + water_q * 0.65f, g.sample_rate);
}

void process_compressor(float& l, float& r, const float* p, float attack_coeff, float release_coeff) {
    const float threshold = p[P_COMP_THRESHOLD];
    const float knee = std::fmax(0.0f, p[P_COMP_KNEE]);
    const float ratio = std::fmax(1.0f, p[P_COMP_RATIO]);
    const float level_db = gain_to_db(std::fmax(std::fabs(l), std::fabs(r)));
    float over = level_db - threshold;
    float compressed_db = level_db;
    if (knee > 0.0001f && over > -knee * 0.5f && over < knee * 0.5f) {
        const float x = over + knee * 0.5f;
        compressed_db = level_db + (1.0f / ratio - 1.0f) * x * x / (2.0f * knee);
    } else if (over >= knee * 0.5f) {
        compressed_db = threshold + over / ratio;
    }
    const float target_gain = db_to_gain(compressed_db - level_db);
    const bool attacking = target_gain < g.compressor_gain;
    const float coeff = attacking ? attack_coeff : release_coeff;
    g.compressor_gain += (target_gain - g.compressor_gain) * coeff;
    g.telemetry[T_COMP_GR_DB] = std::fmax(g.telemetry[T_COMP_GR_DB], -gain_to_db(std::fmin(1.0f, g.compressor_gain)));
    const float gain = g.compressor_gain * p[P_COMP_MAKEUP];
    l *= gain;
    r *= gain;
}

} // namespace

extern "C" {

struct KesshoDynamicsDriftInstance {
    DynamicsDriftState state;
};

int dynamics_drift_init(float sample_rate) {
    init_dynamics_drift_state(g, sample_rate);
    return 0;
}

int dynamics_drift_reset(float sample_rate) {
    init_dynamics_drift_state(g, sample_rate);
    return 0;
}

void dynamics_drift_destroy(void) {
    std::memset(&g, 0, sizeof(g));
}

float* dynamics_drift_get_input_ptr(void) {
    return g.input;
}

float* dynamics_drift_get_output_ptr(void) {
    return g.output;
}

float* dynamics_drift_get_params_ptr(void) {
    return g.param_buffer;
}

float* dynamics_drift_get_telemetry_ptr(void) {
    return g.telemetry;
}

void dynamics_drift_commit_params(void) {
    for (int i = 0; i < KESSHO_DYNAMICS_DRIFT_PARAM_COUNT; ++i) {
        const float value = std::isfinite(g.param_buffer[i]) ? g.param_buffer[i] : 0.0f;
        g.target[i] = value;
        if (!g.params_initialized) g.current[i] = value;
    }
    g.params_initialized = 1;
}

void dynamics_drift_process_block(int block_size) {
    if (block_size <= 0) return;
    if (block_size > KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE) block_size = KESSHO_DYNAMICS_DRIFT_MAX_BLOCK_SIZE;
    for (int i = 0; i < KESSHO_DYNAMICS_DRIFT_TELEMETRY_COUNT; ++i) {
        g.telemetry[i] = 0.0f;
    }
    g.telemetry[T_DROPOUT_GAIN] = 1.0f;
    g.telemetry[T_END_DETECTOR_DB] = -120.0f;
    g.telemetry[T_END_BAND_SPLIT_HZ] = 170.0f;
    g.telemetry[T_MASTER_SAT_OVERSAMPLING_FACTOR] = 1.0f;
    if (!g.params_initialized || g.target[P_ACTIVE] < 0.5f) {
        std::memcpy(g.output, g.input, static_cast<size_t>(block_size) * 2 * sizeof(float));
        return;
    }

    const float block_smooth = smooth_coeff(0.035f, g.sample_rate, block_size);
    for (int i = 0; i < KESSHO_DYNAMICS_DRIFT_PARAM_COUNT; ++i) {
        g.current[i] += (g.target[i] - g.current[i]) * block_smooth;
    }
    g.current[P_ACTIVE] = g.target[P_ACTIVE];
    g.current[P_ALLPASS_ACTIVE] = g.target[P_ALLPASS_ACTIVE];

    float* p = g.current;
    g.telemetry[T_END_BAND_SPLIT_HZ] = clampf(p[P_END_COMP_BAND_SPLIT_HZ], 90.0f, 320.0f);
    g.telemetry[T_END_COMP_MODE] = p[P_END_COMP_MODE];
    const float end_comp_attack_coeff = smooth_coeff(p[P_END_COMP_ATTACK], g.sample_rate);
    const MasterChainPrepared prepared = prepare_master_chain(p);
    if (g.master_only != 0) {
        for (int i = 0; i < block_size; ++i) {
            const float in_l = std::isfinite(g.input[i * 2]) ? g.input[i * 2] : 0.0f;
            const float in_r = std::isfinite(g.input[i * 2 + 1]) ? g.input[i * 2 + 1] : in_l;
            g.telemetry[T_INPUT_PEAK] = std::fmax(
                g.telemetry[T_INPUT_PEAK],
                std::fmax(std::fabs(in_l), std::fabs(in_r)));

            float out_l = in_l;
            float out_r = in_r;
            process_master_saturation(out_l, out_r, p);
            process_end_chain(out_l, out_r, p, end_comp_attack_coeff, prepared);
            process_two_band_clarity_comp(out_l, out_r, p, prepared);
            process_clarity_lift(out_l, out_r, p, prepared);
            g.telemetry[T_OUTPUT_PEAK] = std::fmax(
                g.telemetry[T_OUTPUT_PEAK],
                std::fmax(std::fabs(out_l), std::fabs(out_r)));
            g.output[i * 2] = out_l;
            g.output[i * 2 + 1] = out_r;
            g.sample_clock++;
#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
            ++g.test_master_skipped_wet_frames;
#endif
        }
        return;
    }

    update_random_hold(p);
    update_water_cv(p);
    const float degrade_color = clamp01(p[P_EROSION_COLOR_INFLUENCE]);
    const float degrade_motion = clamp01(p[P_EROSION_MOTION_INFLUENCE]);
    const float degrade_failure = clamp01(p[P_EROSION_FAILURE_INFLUENCE]);
    const float anti_comb = clamp01(p[P_DRIFT_ANTI_COMB]);
    const float diffusion = clamp01(p[P_DRIFT_DIFFUSION]);
    const float drift_quality = clampf(p[P_DRIFT_QUALITY], 0.0f, 2.0f);
    const bool use_cubic_delay = drift_quality >= 1.0f;
    const bool use_microtap = drift_quality >= 2.0f && diffusion > 0.001f;
    const float erosion_quality = clampf(p[P_EROSION_QUALITY], 0.0f, 2.0f);
    const bool use_profile_eq = erosion_quality >= 1.0f && p[P_EROSION_PROFILE_AMOUNT] > 0.001f;
    const bool use_dither = erosion_quality >= 1.0f && p[P_EROSION_DITHER_AMOUNT] > 0.001f;
    g.telemetry[T_DRIFT_DIFFUSION] = diffusion;
    g.telemetry[T_EROSION_PROFILE_AMOUNT] = clamp01(p[P_EROSION_PROFILE_AMOUNT]);
    const float water_amount = clamp01(p[P_SHALLOW] + p[P_ABYSS]);
    const float water_delay_cv_mix = clamp01(p[P_SHALLOW] * 0.72f + p[P_ABYSS] * 0.54f);
    const float water_cv_lag = std::fmax(
        0.02f,
        p[P_RANDOM_HOLD_LAG] * (0.32f + p[P_ABYSS] * 0.22f + p[P_SHALLOW] * 0.1f)
    );
    const float water_cv_base_coeff = smooth_coeff(water_cv_lag, g.sample_rate);
    const float hold_coeff = smooth_coeff(std::fmax(0.012f, p[P_RANDOM_HOLD_LAG] * 0.48f + (1.0f - p[P_RATE]) * 0.045f), g.sample_rate);
    const float env_coeff = one_pole_coeff(p[P_ENV_FILTER_HZ], g.sample_rate);
    const float lpg_attack_coeff = smooth_coeff(0.2f + p[P_ABYSS] * 0.035f - p[P_SHALLOW] * 0.02f, g.sample_rate);
    const float lpg_decay_coeff = smooth_coeff(0.005f, g.sample_rate);
    const float lpg_cv_attack_coeff = smooth_coeff(0.012f + p[P_ABYSS] * 0.006f, g.sample_rate);
    const float lpg_cv_decay_coeff = smooth_coeff(0.075f + clampf(p[P_RANDOM_HOLD_LAG], 0.0f, 2.0f) * 0.025f + p[P_ABYSS] * 0.025f, g.sample_rate);
    const float drift_coeff = one_pole_coeff(p[P_RANDOM_DRIFT_FILTER_HZ], g.sample_rate);
    const float tape_wow_blend = clamp01(
        degrade_motion * 0.58f +
        p[P_EROSION_WEAR] * degrade_color * 0.24f +
        p[P_EROSION_GENERATION] * degrade_color * 0.10f +
        p[P_EROSION_CORROSION] * degrade_failure * 0.08f
    );
    const float water_random_blend = clamp01(p[P_SHALLOW] * 0.52f + p[P_ABYSS] * 0.62f);
    const float water_flutter_blend = clamp01(p[P_SHALLOW] * 0.42f + p[P_ABYSS] * 0.46f);
    const float wow_wander_coeff = one_pole_coeff(
        0.03f + p[P_WOW_FREQ] * 0.45f + p[P_RANDOM_DRIFT_FILTER_HZ] * 0.24f,
        g.sample_rate
    );
    const float wow_wander_slow_coeff = one_pole_coeff(
        0.008f + p[P_WOW_FREQ] * 0.11f + p[P_RANDOM_DRIFT_FILTER_HZ] * 0.05f,
        g.sample_rate
    );
    const float dropout_coeff = one_pole_coeff(p[P_DROPOUT_FILTER_HZ], g.sample_rate);
    const float comp_attack_coeff = smooth_coeff(p[P_COMP_ATTACK], g.sample_rate);
    const float comp_release_coeff = smooth_coeff(p[P_COMP_RELEASE], g.sample_rate);
    update_static_filters(p);
    g.telemetry[T_DRIFT_MIN_DELAY_MS] = kDriftFullWetMinDelayS * 1000.0f;
    const float dither_amount = use_dither ? p[P_EROSION_DITHER_AMOUNT] : 0.0f;
    const ErosionPrepared erosion = prepare_erosion(
        p[P_EROSION_MIX], p[P_EROSION_ALIAS] * degrade_failure,
        p[P_EROSION_GENERATION] * degrade_color, p[P_EROSION_CORROSION] * degrade_failure,
        p[P_EROSION_WEAR] * degrade_color, dither_amount);
    if (use_profile_eq) update_media_profile_filters(p);

    for (int i = 0; i < block_size; ++i) {
        if ((i & 15) == 0) {
            update_modulated_filters(p);
        }

        const float in_l = std::isfinite(g.input[i * 2]) ? g.input[i * 2] : 0.0f;
        const float in_r = std::isfinite(g.input[i * 2 + 1]) ? g.input[i * 2 + 1] : in_l;
        const float mono = (in_l + in_r) * 0.5f;
        g.telemetry[T_INPUT_PEAK] = std::fmax(g.telemetry[T_INPUT_PEAK], std::fmax(std::fabs(in_l), std::fabs(in_r)));

        const float abs_mono = std::fabs(mono);
        if (water_amount > 0.0001f) {
            const float follower_coeff = abs_mono > g.lpg_env ? lpg_attack_coeff : lpg_decay_coeff;
            g.lpg_env += (abs_mono - g.lpg_env) * follower_coeff;
            const float cv_diff = g.lpg_env - g.env;
            const float cv_coeff = cv_diff > 0.0f ? lpg_cv_attack_coeff : lpg_cv_decay_coeff;
            g.env += cv_diff * cv_coeff;
        } else {
            g.lpg_env = abs_mono;
            g.env += (abs_mono - g.env) * env_coeff;
        }
        g.telemetry[T_ENV] = std::fmax(g.telemetry[T_ENV], g.env);

        g.hold_main += (g.hold_main_target - g.hold_main) * hold_coeff;
        g.hold_spread += (g.hold_spread_target - g.hold_spread) * hold_coeff;
        const float water_main_diff = g.water_cv_main_target - g.water_cv_main;
        const float water_spread_diff = g.water_cv_spread_target - g.water_cv_spread;
        const float water_main_coeff = clampf(
            water_cv_base_coeff * (1.0f + std::fabs(water_main_diff) * (1.6f + water_amount * 1.2f)),
            water_cv_base_coeff,
            0.095f
        );
        const float water_spread_coeff = clampf(
            water_cv_base_coeff * (1.0f + std::fabs(water_spread_diff) * (1.8f + water_amount * 1.1f)),
            water_cv_base_coeff,
            0.11f
        );
        g.water_cv_main += water_main_diff * water_main_coeff;
        g.water_cv_spread += water_spread_diff * water_spread_coeff;

        const float white_l = rand_bipolar();
        const float white_r = rand_bipolar();
        g.noise_lp_l += (white_l - g.noise_lp_l) * 0.035f;
        g.noise_lp_r += (white_r - g.noise_lp_r) * 0.035f;
        g.drift_noise += (white_l - g.drift_noise) * drift_coeff;
        g.wow_wander += (white_l - g.wow_wander) * wow_wander_coeff;
        g.wow_wander_slow += (white_r - g.wow_wander_slow) * wow_wander_slow_coeff;
        g.dropout_noise += (white_r - g.dropout_noise) * dropout_coeff;

        g.wow_phase += p[P_WOW_FREQ] / g.sample_rate;
        if (g.wow_phase >= 1.0f) g.wow_phase -= 1.0f;
        g.flutter_phase += p[P_FLUTTER_FREQ] / g.sample_rate;
        if (g.flutter_phase >= 1.0f) g.flutter_phase -= 1.0f;
        const float cyclic_wow = std::sin(2.0f * static_cast<float>(M_PI) * g.wow_phase);
        const float tape_wow = clampf(
            g.wow_wander * 0.64f +
            g.wow_wander_slow * 0.46f +
            g.hold_main * 0.22f +
            g.drift_noise * 0.18f,
            -1.0f,
            1.0f
        );
        const float unstable_cyclic_wow = cyclic_wow * clampf(0.78f + g.wow_wander_slow * 0.16f, 0.62f, 1.0f);
        const float wow_blend = clampf(
            tape_wow_blend * 0.46f + degrade_motion * 0.04f + water_random_blend,
            0.0f,
            0.88f
        );
        const float wow = unstable_cyclic_wow * (1.0f - wow_blend) + tape_wow * wow_blend;
        const float cyclic_flutter = 4.0f * std::fabs(g.flutter_phase - 0.5f) - 1.0f;
        const float tape_flutter = clampf(
            cyclic_flutter * (0.28f * (1.0f - water_flutter_blend * 0.6f)) +
            g.drift_noise * 0.46f +
            g.wow_wander * 0.26f,
            -1.0f,
            1.0f
        );
        const float flutter_blend = clampf(tape_wow_blend * 0.60f + water_flutter_blend, 0.0f, 0.88f);
        const float flutter = cyclic_flutter * (1.0f - flutter_blend) + tape_flutter * flutter_blend;
        const float flutter_random = g.drift_noise * p[P_FLUTTER_RANDOM_DEPTH];
        const float jitter = white_l * p[P_JITTER_DEPTH];

        const float main_delay_cv = g.hold_main * (1.0f - water_delay_cv_mix) + g.water_cv_main * water_delay_cv_mix;
        const float spread_delay_cv = g.hold_spread * (1.0f - water_delay_cv_mix) + g.water_cv_spread * water_delay_cv_mix;
        const float delay_mod_trim = clampf(1.0f - p[P_ABYSS] * 0.35f, 0.4f, 1.0f);
        const float dry_gain_for_comb = clamp01(p[P_DRY]);
        const float wet_gain_for_comb = clamp01(p[P_WET]);
        const float comb_risk = clamp01(4.0f * dry_gain_for_comb * wet_gain_for_comb);
        const float min_delay_s =
            kDriftFullWetMinDelayS +
            (kDriftMixedMinDelayS - kDriftFullWetMinDelayS) * comb_risk * anti_comb;
        const float main_delay_s = clampf(
            p[P_BASE_DELAY] + (wow * p[P_WOW_DEPTH] + flutter * p[P_FLUTTER_DEPTH] + main_delay_cv * p[P_RANDOM_DELAY_DEPTH] + g.drift_noise * p[P_RANDOM_DRIFT_DEPTH] + jitter) * delay_mod_trim,
            min_delay_s,
            kDriftMaxDelayS
        );
        const float spread_delay_s = clampf(
            p[P_SPREAD_DELAY] + (wow * p[P_WOW_DEPTH] + (flutter + flutter_random) * p[P_FLUTTER_DEPTH] + spread_delay_cv * p[P_RANDOM_SPREAD_DELAY_DEPTH] + g.drift_noise * p[P_RANDOM_DRIFT_DEPTH] + jitter) * delay_mod_trim,
            min_delay_s,
            kDriftMaxDelayS
        );
        g.telemetry[T_DRIFT_COMB_RISK] = std::fmax(g.telemetry[T_DRIFT_COMB_RISK], comb_risk);
        g.telemetry[T_DRIFT_MIN_DELAY_MS] = std::fmax(g.telemetry[T_DRIFT_MIN_DELAY_MS], min_delay_s * 1000.0f);

        g.main_delay[g.write_pos] = mono;
        const float main = use_cubic_delay
            ? read_delay_cubic(g.main_delay, main_delay_s * g.sample_rate)
            : read_delay(g.main_delay, main_delay_s * g.sample_rate);
        const float spread = use_cubic_delay
            ? read_delay_cubic(g.main_delay, spread_delay_s * g.sample_rate)
            : read_delay(g.main_delay, spread_delay_s * g.sample_rate);
        float main_read = main;
        float spread_read = spread;
        const float decor_amount = use_microtap
            ? comb_risk * clamp01(p[P_SHALLOW] + p[P_ABYSS] * 0.65f) * diffusion * 0.16f
            : 0.0f;
        if (decor_amount > 0.001f) {
            const float main_offset_s = 0.00145f + g.water_cv_spread * 0.00025f;
            const float spread_offset_s = -0.00110f + g.water_cv_main * 0.00020f;
            const float main_b = read_delay_cubic(
                g.main_delay,
                clampf(main_delay_s + main_offset_s, min_delay_s, kDriftMaxDelayS) * g.sample_rate);
            const float spread_b = read_delay_cubic(
                g.main_delay,
                clampf(spread_delay_s + spread_offset_s, min_delay_s, kDriftMaxDelayS) * g.sample_rate);
            main_read = main_read + (main_b - main_read) * decor_amount;
            spread_read = spread_read + (spread_b - spread_read) * decor_amount;
        }
        if (++g.write_pos == g.delay_size) g.write_pos = 0;

        float main_l = 0.0f, main_r = 0.0f, spread_l = 0.0f, spread_r = 0.0f;
        const float water_spread_motion = g.water_cv_spread * p[P_STEREO] * (p[P_SHALLOW] * 0.24f + p[P_ABYSS] * 0.34f);
        const float water_gain_motion = clampf(
            1.0f + g.water_cv_main * (p[P_SHALLOW] * 0.08f + p[P_ABYSS] * 0.05f),
            0.72f,
            1.24f
        );
        const float spread_gain_motion = clampf(
            1.0f + g.water_cv_spread * (p[P_SHALLOW] * 0.18f + p[P_ABYSS] * 0.1f),
            0.68f,
            1.28f
        );
        pan_mono(main_read * p[P_MAIN_DELAY_GAIN] * water_gain_motion, p[P_MAIN_PAN] - water_spread_motion * 0.38f, main_l, main_r);
        pan_mono(spread_read * p[P_SPREAD_DELAY_GAIN] * spread_gain_motion, p[P_SPREAD_PAN] + water_spread_motion, spread_l, spread_r);
        float wet_l = main_l + spread_l;
        float wet_r = main_r + spread_r;
        g.telemetry[T_WET_PEAK] = std::fmax(g.telemetry[T_WET_PEAK], std::fmax(std::fabs(wet_l), std::fabs(wet_r)));

        wet_l = erosion_sample(wet_l, 0, white_l, erosion);
        wet_r = erosion_sample(wet_r, 1, white_r, erosion);

        process_media_event(wet_l, wet_r, p);
        if (use_profile_eq) {
            wet_l = g.media_body_l.process(wet_l);
            wet_r = g.media_body_r.process(wet_r);
            wet_l = g.media_notch_l.process(wet_l);
            wet_r = g.media_notch_r.process(wet_r);
        }
        g.telemetry[T_EROSION_EVENT_ENV] = std::fmax(g.telemetry[T_EROSION_EVENT_ENV], g.media_event_env);
        g.telemetry[T_EROSION_EVENT_GAIN_DB] = std::fmin(g.telemetry[T_EROSION_EVENT_GAIN_DB], g.media_event_gain_db);

        wet_l = g.hp_l.process(wet_l);
        wet_r = g.hp_r.process(wet_r);
        if (p[P_ALLPASS_ACTIVE] > 0.5f && diffusion > 0.001f) {
            wet_l = g.ap_a_l.process(wet_l);
            wet_r = g.ap_a_r.process(wet_r);
            wet_l = g.ap_b_l.process(wet_l);
            wet_r = g.ap_b_r.process(wet_r);
        }
        wet_l = g.head_l.process(wet_l);
        wet_r = g.head_r.process(wet_r);
        wet_l = g.lp_l.process(wet_l);
        wet_r = g.lp_r.process(wet_r);
        wet_l = g.lp2_l.process(wet_l);
        wet_r = g.lp2_r.process(wet_r);

        process_compressor(wet_l, wet_r, p, comp_attack_coeff, comp_release_coeff);

        wet_l = saturate_drift(wet_l, p[P_SATURATION], p[P_CORROSION]);
        wet_r = saturate_drift(wet_r, p[P_SATURATION], p[P_CORROSION]);

        const float dropout_dip = std::fmax(0.0f, -g.dropout_noise);
        const float dropout_gain = clampf(p[P_DROPOUT_GAIN] - dropout_dip * p[P_DROPOUT_DEPTH], 0.0f, 1.25f);
        g.telemetry[T_DROPOUT_GAIN] = std::fmin(g.telemetry[T_DROPOUT_GAIN], dropout_gain);
        wet_l *= dropout_gain;
        wet_r *= dropout_gain;

        const float water_cv_bloom = std::fmax(0.0f, g.water_cv_main) * (p[P_SHALLOW] * 0.035f);
        const float wet_gain = clampf(p[P_WET] + g.env * p[P_ENV_TO_WET_GAIN] + water_cv_bloom, 0.0f, 1.5f);
        const float noise_gain = p[P_NOISE_GAIN];
        const float noise_l = g.noise_lp_l * noise_gain;
        const float noise_r = g.noise_lp_r * noise_gain;
        float out_l = in_l * p[P_DRY] + wet_l * wet_gain;
        float out_r = in_r * p[P_DRY] + wet_r * wet_gain;
        process_master_saturation(out_l, out_r, p);
        process_end_chain(out_l, out_r, p, end_comp_attack_coeff, prepared);
        process_two_band_clarity_comp(out_l, out_r, p, prepared);
        process_clarity_lift(out_l, out_r, p, prepared);
        out_l += noise_l;
        out_r += noise_r;
#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
        ++g.test_wet_work_frames;
#endif
        g.telemetry[T_OUTPUT_PEAK] = std::fmax(g.telemetry[T_OUTPUT_PEAK], std::fmax(std::fabs(out_l), std::fabs(out_r)));
        g.output[i * 2] = out_l;
        g.output[i * 2 + 1] = out_r;
        g.sample_clock++;
    }
}

KesshoDynamicsDriftInstance* dynamics_drift_instance_create(float sample_rate) {
    return dynamics_drift_instance_create_with_role(sample_rate, 0);
}

KesshoDynamicsDriftInstance* dynamics_drift_instance_create_with_role(float sample_rate, int master_only) {
    auto* instance = new (std::nothrow) KesshoDynamicsDriftInstance{};
    if (instance == nullptr) return nullptr;
    init_dynamics_drift_state(instance->state, sample_rate, master_only);
    return instance;
}

void dynamics_drift_instance_destroy(KesshoDynamicsDriftInstance* instance) {
    delete instance;
}

int dynamics_drift_instance_reset(KesshoDynamicsDriftInstance* instance, float sample_rate) {
    if (instance == nullptr) return 0;
    const int master_only = instance->state.master_only;
    init_dynamics_drift_state(instance->state, sample_rate, master_only);
    return 1;
}

float* dynamics_drift_instance_get_input_ptr(KesshoDynamicsDriftInstance* instance) {
    return instance != nullptr ? instance->state.input : nullptr;
}

float* dynamics_drift_instance_get_output_ptr(KesshoDynamicsDriftInstance* instance) {
    return instance != nullptr ? instance->state.output : nullptr;
}

float* dynamics_drift_instance_get_params_ptr(KesshoDynamicsDriftInstance* instance) {
    return instance != nullptr ? instance->state.param_buffer : nullptr;
}

float* dynamics_drift_instance_get_telemetry_ptr(KesshoDynamicsDriftInstance* instance) {
    return instance != nullptr ? instance->state.telemetry : nullptr;
}

void dynamics_drift_instance_commit_params(KesshoDynamicsDriftInstance* instance) {
    if (instance == nullptr) return;
    ScopedDynamicsDriftState scoped(instance->state);
    dynamics_drift_commit_params();
}

void dynamics_drift_instance_process_block(KesshoDynamicsDriftInstance* instance, int block_size) {
    if (instance == nullptr) return;
    ScopedDynamicsDriftState scoped(instance->state);
    dynamics_drift_process_block(block_size);
}

#if defined(KESSHO_PRODUCT_ENABLE_DEBUG_API)
unsigned long long dynamics_drift_instance_get_test_wet_work_frames(
    const KesshoDynamicsDriftInstance* instance) {
    return instance != nullptr ? instance->state.test_wet_work_frames : 0;
}

unsigned long long dynamics_drift_instance_get_test_master_skipped_wet_frames(
    const KesshoDynamicsDriftInstance* instance) {
    return instance != nullptr ? instance->state.test_master_skipped_wet_frames : 0;
}
#endif

} // extern "C"
