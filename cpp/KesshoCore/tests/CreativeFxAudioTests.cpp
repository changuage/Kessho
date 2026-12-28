// Exercise the actual reader and module, including the first commit after prepare.
// This standalone test owns the granular translation unit to reach private readers.
#include "wasm/granular-fx/kessho_granular.cpp"
#include "KesshoCharacterReverbModule.h"
#include "character/CalibratedBank.h"
#include "character/CharacterSpace.h"
#include "cpp/KesshoCore/src/product/fx/ProductCreativeFxWire.h"
#include <cassert>
#include <cstdio>
#include <memory>
#include <vector>

namespace {
using namespace kessho::reverb_character;
using namespace kessho::core;

void checkSplice(int sr, float rate, bool reverse, bool constant) {
    auto state = std::make_unique<GranularState>();
    auto& m = state->mosaic;
    const int frames = sr / 2;
    std::vector<float> data(frames);
    for (int i = 0; i < frames; ++i)
        data[i] = constant ? .5f : .5f * std::sin(2 * pi * 221.3 * i / sr);
    state->buffer_l = state->buffer_r = data.data();
    state->buffer_size = state->history.frames_written = frames;
    mosaicPrepareWindows(m, sr);
    auto& f = m.fragment[56];
    f.kind = 2;
    f.safeSplice = true;
    f.reverse = reverse;
    f.length = frames;
    f.rate = rate;
    f.gain = f.panL = f.panR = 1;
    f.spliceSamples = int(sr * .0145);
    float previous = 0;
    for (int i = 0; i < 3 * frames / rate; ++i) {
        float l = 0, r = 0;
        mosaicRenderFragment(state.get(), f, l, r, 1);
        assert(l == r);
        if (constant) assert(l == .5f);
        if (i) assert(std::abs(l - previous) < .019f * rate);
        previous = l;
        assert(f.position == std::fmod((i + 1) * rate, float(frames)));
    }
}

void checkForest() {
    assert(granular_init_with_history(48000, 16, KESSHO_GRANULAR_HISTORY_FIXED) == 0);
    granular_set_enabled(1);
    granular_set_dry_wet(1);
    assert(granular_set_mosaic_controls(125, .4, .5, .5, .25, 0));
    assert(granular_set_form(1));
    granular_set_mosaic_echo_overrides(7, 250, 0, 0);
    for (int j = 0; j < 4; ++j) granular_set_voice_mode(j, j == 0, 1);
    granular_set_voice_output(0, 1, 0, 0, 0);
    granular_set_mosaic_layer_rate(0, 1);
    float a[128], l[128], r[128], prev = 0, peak = 0;
    for (int k = 0; k < 1200; ++k) {
        for (int j = 0; j < 128; ++j) a[j] = .5f * std::sin(2 * pi * 220 * (128*k+j) / 48000.);
        granular_process_planar(a, a, l, r, 128);
        for (float v : l) {
            assert(std::abs(v - prev) < .007f);
            peak = std::max(peak, std::abs(v));
            prev = v;
        }
    }
    assert(peak > .1f && g_state->mosaic.forestLaunches >= 2);
    // Replace a persistent reader mid-flight with a different speed.
    const auto launches = g_state->mosaic.forestLaunches;
    assert(granular_set_mosaic_layer_rate(0, 2));
    for (int k = 1200; k < 1500; ++k) {
        for (int j = 0; j < 128; ++j) a[j] = .5f * std::sin(2 * pi * 220 * (128*k+j) / 48000.);
        granular_process_planar(a, a, l, r, 128);
        for (float v : l) {
            assert(std::abs(v - prev) < .018f);
            prev = v;
        }
    }
    assert(g_state->mosaic.forestLaunches > launches);
    granular_destroy();
}

void checkEcho() {
    MosaicEcho e{};
    e.capacity = 32768;
    for (float space : {0.f, .25f, .5f, .75f, 1.f}) {
        float last = 0;
        for (int i = 0; i <= 1000; ++i) {
            mosaicEchoControls(e, 48000, 125, .9f, i / 1000.f, space);
            assert(e.feedbackTarget >= last && e.feedbackTarget - last < .00151f);
            last = e.feedbackTarget;
        }
        assert(std::abs(last - .45f * (1 - space)) < 1e-6f);
    }
    e.overrideMask = 4;
    e.overrideFeedback = .123f;
    mosaicEchoControls(e, 48000, 125, .9f, .7f, .5f);
    assert(e.feedbackTarget == e.overrideFeedback);
}

std::vector<float> impulse(int id, bool reset, bool mono, int seconds) {
    auto module = createCharacterReverbModule();
    assert(module->prepare(48000, 128));
    State state;
    assert(calibratedVariation(id, state));
    if (mono) {
        assert(holdAdvanced(state, Width, 0));
        module->params()[9] = .5f;
        module->params()[13] = .5f;
        module->params()[14] = .5f;
    }
    assert(configureCharacterReverbModule(*module, state));
    if (reset) module->reset();
    std::vector<float> energy;
    float input[128]{.5f}, l[128], r[128];
    double total = 0;
    for (int k = 0; k < seconds * 375; ++k) {
        module->processPlanarStereo(input, input, l, r, 128);
        input[0] = 0;
        for (int j = 0; j < 128; ++j) {
            assert(std::isfinite(l[j]) && std::isfinite(r[j]));
            if (mono) assert(l[j] == r[j]);
            total += l[j]*l[j] + r[j]*r[j];
            energy.push_back(float(total));
        }
    }
    assert(total > 1e-7);
    return energy;
}

void checkReverb() {
    for (int id = 0; id < 18; ++id) impulse(id, false, true, 2);
    for (int id : {0, 2, 6, 9, 10}) {
        auto e = impulse(id, false, false, 6);
        assert(e == impulse(id, true, false, 6));
        const float early = e[4799] / e.back();
        if (id == 0) assert(early > .37f && early < .44f);
        if (id == 2) assert(early > .25f && early < .32f);
        if (id == 6) {
            assert(e[0] > 0 && e[959] / e.back() > .56f && e[959] / e.back() < .62f);
            const float late90 = e[959] + .9f * (e.back() - e[959]);
            assert(e[48000 * 16/10] < late90 && e[48000 * 21/10] > late90);
        }
        if (id >= 9) assert(e[23999] < .01f * e.back());
    }
}

void checkNebula() {
    using namespace kessho::product::internal;
    const auto cloud = impulse(13, false, false, 12);
    const auto reverse = impulse(15, false, false, 12);
    const auto original = impulse(9, false, false, 12);
    assert(cloud[4800] == 0 && cloud[48000] > 0);
    assert(reverse[24000] < .01f * reverse.back());
    assert(reverse[5*48000] < .9f * reverse.back());
    assert(original[5*48000] > .999f * original.back());
    assert(timedMs(-.5f, 120) == 250 && timedMs(-1, 30) == 1000);

    CreativeFxDecoded fx;
    fx.flags = KESSHO_PRODUCT_FX_CREATIVE_MASK;
    fx.granular.controls.echo_time_ms = 683;
    auto& s = fx.reverb;
    assert(calibratedVariation(17, s));
    assert(resolveValid(s).blend == .5f && resolveValid(s).linger == 1);
    s.freeze = true;
    s.warp = 0;
    s.time = -.5f;
    s.feedback = 100;
    s.crossover = 380;
    CreativeWire wire;
    uint32_t size = 0;
    assert(encodeCreativeFx(fx, wire, size) && size == wire.size());
    CreativeFxDecoded decoded;
    assert(decodeCreativeFx(wire.data(), size, decoded));
    const auto t = resolveValid(decoded.reverb);
    assert(decoded.reverb.freeze && t.macro[Decay] == 120 && t.crossover == 380);
    const auto uniform = tune(48000, 50, t);
    for (float d : uniform.delay) assert(std::abs(d - 12000) < .01f);
    wire.back() = 0xff;
    assert(!decodeCreativeFx(wire.data(), size, decoded));
}

void checkLiveChanges() {
    for (int sr : {44100, 48000, 96000}) {
        CharacterSpace space;
        assert(space.prepare(sr));
        State state;
        Targets targets;
        assert(calibratedVariation(9, state) && resolve(state, targets));
        assert(space.set(state.character, targets));
        space.sample(.5f, .5f);
        // Switch before the inverse crest. The pending swell must survive.
        assert(calibratedVariation(4, state) && resolve(state, targets));
        assert(space.set(state.character, targets));
        double crest = 0;
        for (int i = 0; i < sr * 2; ++i) {
            const auto v = space.sample(0, 0);
            if (i > sr / 2) crest += v.l * v.l + v.r * v.r;
        }
        assert(crest > 1e-6);
        for (int i = 0; i < 50; ++i) {
            if (i == 20) assert(calibratedVariation(15, state) && resolve(state, targets));
            if (i >= 20) {
                targets.timeMs = i % 2 ? 24 : 1000;
                targets.warp = i % 2 ? 100 : 0;
            }
            targets.macro[Size] = i % 2 ? 100 : 0;
            targets.macro[Motion] = 100;
            assert(space.set(i >= 20 ? 150 : i % 2 ? 100 : 0, targets));
            for (int j = 0; j < 1024; ++j) {
                const auto v = space.sample(j ? 0 : .25f, 0);
                assert(std::abs(v.l) < 1 && std::abs(v.r) < 1);
            }
        }
    }
}

void checkSleep() {
    for (int id : {6, 9}) {
        State state;
        Targets t;
        CharacterSpace space;
        assert(space.prepare(48000) && calibratedVariation(id, state) && resolve(state, t));
        assert(space.set(state.character, t));
        space.sample(.5f, .5f);
        int n = 0;
        while (space.pendingTail() && n < 48000*24) {
            for (int j = 0; j < 128; ++j) space.sample(0, 0);
            n += 128;
        }
        assert(n > 48000*3 && n < 48000*24);
        assert(calibratedVariation(6, state) && resolve(state, t) && space.set(state.character, t));
        assert(space.sample(.5f, .5f).l > .01f);
        space.setFreeze(true);
        for (int j = 0; j < 48000*2; ++j) space.sample(0, 0);
        assert(space.pendingTail());
    }
    ReverseAccent reverse;
    assert(reverse.prepare(48000));
    reverse.set(1, 16);
    constexpr int arrival = 2 * (48000 * 16 - 1) - 48000;
    for (int n = 0; n < 48000 * 32; ++n) {
        const float x = n == 48000 ? .5f : 0.f;
        const auto wet = reverse.sample({x, x});
        if (n >= 48000 && n < arrival) assert(reverse.pending());
        if (n == arrival) assert(wet.l > .01f);
    }
    assert(!reverse.pending());
}

void writeFixtures() {
    using namespace kessho::product::internal;
    for (const char* name : {"standard.hex", "layers.hex", "frozen.hex"}) {
        FILE* file = std::fopen(name, "w");
        assert(file);
        const bool layers = name[0] == 'l', freeze = name[0] == 'f';
        for (unsigned flags = 1; flags <= 3; ++flags) {
            if ((layers && flags == 2) || (freeze && flags == 1)) continue;
            CreativeFxDecoded fx;
            fx.flags = flags << 16;
            fx.reverb.freeze = freeze;
            if (layers || (freeze && flags == 3)) {
                auto& c = fx.granular.controls;
                c.echo_time_ms = 683;
                c.layers[0].mask = c.layers[2].mask = 1;
                c.layers[0].direction = 3;
                c.layers[2].direction = 2;
            }
            CreativeWire out;
            uint32_t size = 0;
            assert(encodeCreativeFx(fx, out, size) && size);
            for (unsigned i = 0; i < size; ++i) std::fprintf(file, "%02x", out[i]);
            std::fputc('\n', file);
        }
        std::fclose(file);
    }
    FILE* bank = std::fopen("bank.txt", "w");
    assert(bank);
    for (int id = 0; id < 18; ++id) {
        State s;
        Targets t;
        assert(calibratedVariation(id, s) && resolve(s, t));
        std::fprintf(bank, "%g", s.character);
        for (float v : t.macro) std::fprintf(bank, " %.9g", v);
        for (float v : t.advanced) std::fprintf(bank, " %.9g", v);
        std::fputc('\n', bank);
    }
    std::fclose(bank);
}
}

int main() {
    for (int sr : {44100, 48000, 96000})
        for (float rate : {.5f, .75f, 1.f, 1.5f, 2.f, 4.f})
            for (bool reverse : {false, true})
                for (bool constant : {false, true})
                    checkSplice(sr, rate, reverse, constant);
    checkForest();
    checkEcho();
    checkReverb();
    checkNebula();
    checkLiveChanges();
    checkSleep();
    writeFixtures();
    std::puts("Creative FX audio and fixture checks passed");
}
