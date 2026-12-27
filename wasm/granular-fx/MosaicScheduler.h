// Versioned private scheduled-slice renderer. Prepared state only; no allocation
// on a control update or sample tick. The main engine owns the sole recorder.
// This is an original floating-point, REA-guided design, not vendor ROM code.
#pragma once

struct MosaicAttemptClock {
    uint64_t last;
    int interval, parentPeriod;
};
struct MosaicFragment {
    uint64_t first, marker;
    int length, elapsed, layer, shape, reverse, safeSplice;
    int kind, attackFrames, fadeTotal, panClass, spliceSamples;
    uint32_t layerRevision,sourceRevision,directionMode;
    float position, rate, panL, panR, gain, gainBase, age, ageLimit;
    int fadeLeft;
    float lastL, lastR;
};
struct MosaicEcho {
    float* buffer[2];
    int capacity, write, previous[2], target[2], requested[2], transition, transitionLength;
    float low1[2], low2[2];
    float mix, feedback, mixTarget, feedbackTarget, smooth, dcCoeff;
    int overrideMask; float overrideTime, overrideMix, overrideFeedback;
    uint64_t time,lastNonzeroWrite;bool wroteSignal;
};
struct MosaicScheduler {
    int enabled, period, variant, shape, activeCount, layerCursor;
    int edgeLength, spliceLength, stopLength;
    float repeats, space, activity, ageSamples, timeMs;
    float layerRate[4];
    KesshoFormLayerSettings layers[4];
    uint32_t layerRevision[4],sourceRevision[4],launchOrdinal[4];
    bool advancedLayers,localOffsets,nextAlternate[4];
    float offsetSmooth[4],mosaicDeficit[4],cloudDeficit[4],localMosaic[4],localCloud[4],localForest[4]; // 0 follows prepared slot family; user override is positive.
    float edge[200], splice[400];
    uint64_t time, lastCapture, lastMarkerTime, attempts, rejected, launches, randomDraws, renewalCaptures;
    bool captured, armed;
    float detectorA, detectorB, tickPhase, recentPeak[12], lowThreshold;
    float attack, release, refractory, meter;
    int peakNext;
    uint32_t randomState, shuffle[32], previousRandom;
    MosaicAttemptClock base, extra;
    // One bounded, shared reader pool in the new Form path. Reference uses only
    // slots 0..9. Other reservations exist only while the corresponding readers run.
    MosaicFragment fragment[64];
    uint64_t activeMask;
    int counts[3];
    int formEnabled, forestSlot[4]; // 1-based slot; zero means absent
    float form, formTarget, formSmooth, mosaicAdmission, layerSmooth, shapeValue;
    float gainTarget[4],panTargetL[4][3],panTargetR[4][3];
    float filterTone,filterToneCurrent,filterCoeff,filterCoeffTarget,filterLowL,filterLowR;
    uint64_t forestNext[4],forestRetryAt[4],cloudLaunches,forestLaunches;
    float cloudPhase;
    float* historyPeak;int historyPeakCapacity,lastBlockSize;
    int formFadeFrames;
    float preEchoL[128], preEchoR[128];
    MosaicEcho echo;
};

static inline float mosaicClamp(float x, float lo, float hi) {
    return x < lo ? lo : (x > hi ? hi : x);
}
static inline int mosaicMin(int a, int b) { return a < b ? a : b; }
static inline int mosaicMax(int a, int b) { return a > b ? a : b; }
static inline float mosaicClean(float x) { return std::isfinite(x) ? x : 0.0f; }
static double mosaicI0(double x) {
    double sum=1.0, term=1.0;
    for (int n=1;n<40;++n) { term*=x*x/(4.0*n*n); sum+=term; if(term<sum*1e-14) break; }
    return sum;
}
static void mosaicPrepareWindows(MosaicScheduler& m, float sr) {
    const double denom=mosaicI0(15.0);
    for(int i=0;i<200;++i) {
        double x=2.0*i/399.0-1.0;
        m.edge[i]=float(mosaicI0(15.0*std::sqrt(1.0-x*x))/denom);
    }
    for(int i=0;i<400;++i) {
        double x=2.0*i/799.0-1.0;
        m.splice[i]=float(mosaicI0(15.0*std::sqrt(1.0-x*x))/denom);
    }
    m.edgeLength=mosaicMax(1,int(std::lround(200.0*sr/48000.0)));
    m.spliceLength=mosaicMax(1,int(std::lround(400.0*sr/48000.0)));
    m.stopLength=mosaicMax(1,int(std::lround(401.0*sr/48000.0)));
}
static inline float mosaicWindow(const float* table, int length, int at, int duration) {
    // Table samples normalized to 48k; interpolate at other session rates.
    const float position=duration<=1 ? float(length-1) : float(at)*float(length-1)/float(duration-1);
    const int a=mosaicMax(0,mosaicMin(length-1,int(position)));
    return table[a]+(table[mosaicMin(a+1,length-1)]-table[a])*(position-float(a));
}
static inline uint32_t mosaicNextWord(MosaicScheduler& m) {
    m.randomState=1664525u*m.randomState+1013904223u;
    const auto i=m.previousRandom&31u;
    m.previousRandom=m.shuffle[i]; m.shuffle[i]=m.randomState;
    ++m.randomDraws;
    return m.previousRandom&0x3fffffffu;
}
static void mosaicSeed(MosaicScheduler& m) {
    for(int i=0;i<8;++i) m.randomState=1664525u*m.randomState+1013904223u;
    for(auto& x:m.shuffle) {m.randomState=1664525u*m.randomState+1013904223u;x=m.randomState;}
    m.previousRandom=m.randomState;
}
static inline int mosaicDelayTarget(float ms, float sr, int capacity) {
    return mosaicMax(1,mosaicMin(capacity-mosaicMax(2,int(std::lround(16.0*sr/48000.0))),int(std::floor(ms)*sr*.001f)));
}
static void mosaicEchoControls(MosaicEcho& e, float sr, float timeMs, float activity, float repeats, float space) {
    const float delayMs=e.overrideMask&1?e.overrideTime:2.f*timeMs;
    e.requested[0]=mosaicDelayTarget(delayMs,sr,e.capacity);
    e.requested[1]=mosaicDelayTarget(delayMs+14.f,sr,e.capacity);
    e.mixTarget=.7f*mosaicClamp((activity-.4f)/.6f,0.f,1.f);
    e.feedbackTarget=repeats<.4f ? 0.f : repeats<.7f ? .45f*(repeats-.4f)/.3f*(1.f-space)
                                             : 0.f;
    if(repeats>=.7f) e.feedbackTarget=.45f*(1.f-mosaicClamp(2.f*space,0.f,1.f));
    if(e.overrideMask&2)e.mixTarget=e.overrideMix;
    if(e.overrideMask&4)e.feedbackTarget=e.overrideFeedback;
}
static inline void mosaicEchoTick(MosaicEcho& e, float& left, float& right) {
    if(e.transition==0&&(e.requested[0]!=e.target[0]||e.requested[1]!=e.target[1])) {
        for(int ch=0;ch<2;++ch) {e.previous[ch]=e.target[ch];e.target[ch]=e.requested[ch];}
        e.transition=e.transitionLength;
    }
    const float t=e.transition ? 1.f-float(e.transition)/float(e.transitionLength) : 1.f;
    e.mix+=(e.mixTarget-e.mix)*e.smooth; e.feedback+=(e.feedbackTarget-e.feedback)*e.smooth;
    float* values[]={&left,&right};
    for(int ch=0;ch<2;++ch) {
        const int ni=(e.write-e.target[ch]+e.capacity)%e.capacity;
        float d=e.buffer[ch][ni];
        if(e.transition){const int oi=(e.write-e.previous[ch]+e.capacity)%e.capacity;d=e.buffer[ch][oi]*(1.f-t)+d*t;}
        const float u=d*e.feedback;
        // Bounded DC removal on local recirculation; distinct from recorder and shared Delay B.
        e.low1[ch]+=e.dcCoeff*(u-e.low1[ch]);
        e.low2[ch]+=e.dcCoeff*(e.low1[ch]-e.low2[ch]);
        const float x=*values[ch];
        const float v=mosaicClamp(x+u-e.low2[ch],-2.f,2.f);
        e.buffer[ch][e.write]=v;if(std::fabs(v)>1e-8f){e.lastNonzeroWrite=e.time;e.wroteSignal=true;}
        *values[ch]=mosaicClamp(x+e.mix*(d-e.feedback*v),-2.f,2.f);
        // Denormal sleep and finite protection at the actual feedback state.
        if(std::fabs(e.low1[ch])<1e-20f)e.low1[ch]=0.f;
        if(std::fabs(e.low2[ch])<1e-20f)e.low2[ch]=0.f;
    }
    if(e.transition>0)--e.transition;
    if(++e.write==e.capacity)e.write=0;++e.time;
}
static bool mosaicPrepare(MosaicScheduler& m, float sr,int historyCapacity=0) {
    mosaicPrepareWindows(m,sr);mosaicSeed(m);
    if(historyCapacity>0){m.historyPeakCapacity=(historyCapacity+127)/128+1;m.historyPeak=(float*)std::calloc(size_t(m.historyPeakCapacity),sizeof(float));if(!m.historyPeak)return false;}
    m.period=int(std::lround(.125f*sr));m.timeMs=125.f;m.repeats=.5f;m.ageSamples=5.f*sr;
    m.armed=true;m.lowThreshold=1.f;
    // Kessho extension: release sufficiently fast to rearm on a new separated onset.
    m.attack=1.f-std::exp(-1.f/(sr*.0015f));m.release=1.f-std::exp(-1.f/(sr*.008f));
    m.refractory=.151f*sr; m.formFadeFrames=mosaicMax(1,int(std::lround(.05f*sr)));
    m.formSmooth=1.f-std::exp(-1.f/(.06f*sr));m.layerSmooth=1.f-std::exp(-1.f/(.025f*sr));
    m.filterCoeff=m.filterCoeffTarget=1.f-std::exp(-2.f*3.14159265358979323846f*1000.f/sr);
    auto& e=m.echo;e.capacity=int(std::lround(32768.0*sr/48000.0));
    e.transitionLength=mosaicMax(1,int(std::lround(143.0*sr/48000.0)));
    e.smooth=1.f-std::exp(-1.f/(.02f*sr)); e.dcCoeff=1.f-std::exp(-2.f*3.14159265358979323846f*30.f/sr);
    for(int ch=0;ch<2;++ch) { e.buffer[ch]=(float*)std::calloc(size_t(e.capacity),sizeof(float));if(!e.buffer[ch])return false; }
    mosaicEchoControls(e,sr,125.f,0.f,.5f,0.f);
    for(int ch=0;ch<2;++ch)e.previous[ch]=e.target[ch]=e.requested[ch];
    e.mix=e.mixTarget;e.feedback=e.feedbackTarget;
    return true;
}
static inline int mosaicShape(int old, float x) {
    // Hysteresis with direct jumps, based on the measured rising/falling MIDI boundaries.
    const float up[]={21.f/127.f,63.f/127.f,100.f/127.f};
    const float down[]={15.f/127.f,57.f/127.f,94.f/127.f};
    while(old<3&&x>=up[old])++old;
    while(old>0&&x<=down[old-1])--old;
    return old;
}
static inline float mosaicCurve(int shape, float p) {
    if(shape==1)return p;
    if(shape==2)return 2.f*mosaicClamp(p<.5f?p:1.f-p,0.f,.5f);
    if(shape==3)return 1.f-p;
    return 1.f;
}
static inline bool mosaicDue(MosaicAttemptClock& c, uint64_t time, int period, int multiplierTwice, bool event) {
    const bool due=event||c.parentPeriod!=period||time-c.last>uint64_t(c.interval);
    c.parentPeriod=period;c.interval=mosaicMax(1,period*multiplierTwice/2);
    return due;
}
// All ordinary events remain independent of host render-block boundaries.
static inline bool mosaicDetectorTick(MosaicScheduler& m,float sr,float left,float right,bool frozen) {
    const float input=(std::fabs(left)+std::fabs(right))*.5f;
    m.detectorA+=(input-m.detectorA)*(input>m.detectorA?m.attack:m.release);
    m.detectorB+=(m.detectorA-m.detectorB)*(m.detectorA>m.detectorB?m.attack:m.release);
    m.tickPhase+=1000.f;
    if(m.tickPhase<sr)return false;
    m.tickPhase-=sr;
    m.recentPeak[m.peakNext]=m.detectorB;if(++m.peakNext==12)m.peakNext=0;
    float peak=0.f;for(float x:m.recentPeak)if(x>peak)peak=x;
    const float level=peak>1e-4f?m.detectorB/peak:0.f; // explicit safe startup extension
    if(level<m.lowThreshold)m.armed=true;
    if(!frozen&&m.armed&&level>.3f&&(!m.captured||m.time-m.lastCapture>=uint64_t(m.refractory))) {
        m.lastCapture=m.time;m.captured=true;m.armed=false;m.lowThreshold=level*.66f;return true;
    }
    return false;
}
