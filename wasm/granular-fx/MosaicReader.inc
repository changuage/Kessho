// Kept adjacent to the existing recorder/voice engine: the same shared history
// supplies every reader. No lookahead into the current host block.
static bool mosaicReadAt(const GranularState* s,const MosaicFragment& f,int index,bool wrap,float& l,float& r) {
    if(wrap){if(index>=f.length)index-=f.length;if(index<0)index+=f.length;}
    const int64_t frame=int64_t(f.first)+(f.reverse?f.length-1-index:index);
    if(frame<0)return false;
    return history_read(s,uint64_t(frame),l,r);
}
static bool mosaicInterpolate(const GranularState* s,const MosaicFragment& f,float p,bool wrap,float& l,float& r) {
    const int a=int(std::floor(p));const float frac=p-float(a);
    if(!mosaicReadAt(s,f,a,wrap,l,r))return false;
    if(frac==0.f)return true;
    float bL,bR;if(!mosaicReadAt(s,f,a+1,wrap,bL,bR))return false;
    l+=(bL-l)*frac;r+=(bR-r)*frac;return true;
}
static void formRegister(MosaicScheduler& m,MosaicFragment& f) {
    m.activeMask|=uint64_t(1)<<(&f-m.fragment);++m.activeCount;++m.counts[f.kind];
}
static void mosaicRetire(MosaicScheduler& m,MosaicFragment& f) {
    const int slot=int(&f-m.fragment);m.activeMask&=~(uint64_t(1)<<slot);--m.activeCount;--m.counts[f.kind];
    if(f.kind==2&&m.forestSlot[f.layer]==slot+1)m.forestSlot[f.layer]=0;
    f.length=0;f.fadeLeft=0;
}
static void formStop(MosaicFragment& f,int frames) {
    if(!f.fadeLeft){f.fadeLeft=f.fadeTotal=frames;}
}
static inline void mosaicRenderFragment(GranularState* s,MosaicFragment& f,float& l,float& r,float forestGain) {
    auto& m=s->mosaic;
    if(!f.length)return;
    float x=0.f,y=0.f;const bool retained=mosaicInterpolate(s,f,f.position,true,x,y);
    bool spliceOk=retained;
    if(retained){
        const int spliceLength=mosaicMin(f.spliceSamples?f.spliceSamples:m.spliceLength,f.length/2);
        const float end=float(f.length);
        const float spliceStart=end-float(spliceLength);
        if(f.safeSplice){
            // A complete capture may have no pre-roll (cold or frozen). Bridge
            // the seam with a continuous read through the middle of this same
            // capture. Both heads run at the authored rate. The primary head
            // still wraps at the full period, including fractional overshoot.
            if(f.position>=spliceStart||(f.wrapped&&f.position<spliceLength)){
                const float offset=f.position>=spliceStart?f.position-end:f.position;
                const float t=1.f-std::abs(offset)/float(spliceLength);
                const float blend=t*t*(3.f-2.f*t);
                float a,b;
                spliceOk=mosaicInterpolate(s,f,.5f*end+offset,true,a,b);
                if(spliceOk){x+=blend*(a-x);y+=blend*(b-y);}
            }
        }else if(f.position>=spliceStart){
            float a,b;
            spliceOk=mosaicInterpolate(s,f,f.position-end,false,a,b);
            if(spliceOk){const int at=int(f.position-spliceStart);
                const float rise=mosaicWindow(m.splice,400,at,spliceLength),fall=mosaicWindow(m.splice,400,spliceLength-1-at,spliceLength);
                x=x*fall+a*rise;y=y*fall+b*rise;}
        }
    }
    if(!retained||!spliceOk){
        // If a writer overtook a reader, paid smooth bounded retirement from the last sample.
        formStop(f,m.stopLength);
        const float k=float(f.fadeLeft)/float(f.fadeTotal);l+=f.lastL*k;r+=f.lastR*k;
        if(--f.fadeLeft==0)mosaicRetire(m,f);return;
    }
    const auto& vp=s->voice[f.layer];
    if(m.formEnabled&&(!vp.enabled||vp.euclid_muted))formStop(f,m.formFadeFrames);
    if(m.formEnabled){f.gain+=(m.gainTarget[f.layer]*f.gainBase-f.gain)*m.layerSmooth;
        f.panL+=(m.panTargetL[f.layer][f.panClass]-f.panL)*m.layerSmooth;f.panR+=(m.panTargetR[f.layer][f.panClass]-f.panR)*m.layerSmooth;}
    float gain=f.gain;
    if(f.kind==2){
        // A persistent head has no one-shot lifetime taper, just a prepared fade-in,
        // continuous Form weight, and an independent replacement/retirement ramp.
        gain*=forestGain;
        if(f.elapsed<f.attackFrames)gain*=float(f.elapsed)/float(f.attackFrames);
    }else{
        int edge=mosaicMin(m.edgeLength,f.length/2);if(f.kind==1)edge=mosaicMax(edge,f.length/5);
        gain*=mosaicCurve(f.shape,float(f.elapsed)/float(f.length));
        if(f.elapsed<edge)gain*=mosaicWindow(m.edge,200,f.elapsed,edge);
        if(f.length-1-f.elapsed<edge)gain*=mosaicWindow(m.edge,200,f.length-1-f.elapsed,edge);
        gain*=mosaicClamp(1.f-f.age/f.ageLimit,0.f,1.f);if(!s->freeze)f.age+=1.f;
    }
    if(f.fadeLeft)gain*=float(f.fadeLeft)/float(f.fadeTotal);
    f.lastL=x*gain*f.panL;f.lastR=y*gain*f.panR;l+=f.lastL;r+=f.lastR;
    f.position+=f.rate;
    while(f.position>=float(f.length)){f.position-=float(f.length);f.wrapped=true;}
    if(f.fadeLeft&&--f.fadeLeft==0){mosaicRetire(m,f);return;}
    if(f.kind==2){if(f.elapsed<f.attackFrames)++f.elapsed;}
    else if(++f.elapsed>=f.length)mosaicRetire(m,f);
}
static inline int formBudget(const GranularState* s){return mosaicMax(12,mosaicMin(64,s->max_total_grains_user));}
// New optional layer control path. No new RNG calls in the measured base
// scheduler: position scatter is a pure hash of the next successful ordinal.
static inline uint32_t formDirectionMode(const MosaicScheduler& m,int layer){return m.layers[layer].mask&1u?m.layers[layer].direction:0u;}
static inline bool formReverse(const GranularState* s,int layer){
    const auto& m=s->mosaic;
    switch(formDirectionMode(m,layer)){case 1:return false;case 2:return true;case 3:return m.nextAlternate[layer];default:return s->voice[layer].reverse;}
}
static inline void formCommitLayer(MosaicScheduler& m,MosaicFragment& f){
    const int layer=f.layer;f.directionMode=formDirectionMode(m,layer);f.layerRevision=m.layerRevision[layer];f.sourceRevision=m.sourceRevision[layer];
    if(f.directionMode==3)m.nextAlternate[layer]=!m.nextAlternate[layer];
    ++m.launchOrdinal[layer];
}
static inline int formLength(const GranularState* s,int layer,int fallback){
    const auto& z=s->mosaic.layers[layer];
    return z.mask&4u?mosaicMax(2*s->mosaic.spliceLength,int(std::lround(z.length_ms*s->sample_rate*.001f))):fallback;
}
static inline float formPosition(const GranularState* s,int layer,float from){
    const auto& m=s->mosaic;const auto& z=m.layers[layer];
    float p=z.mask&2u?z.position:from;
    if(z.mask&16u){const uint64_t period=uint64_t(s->sample_rate*8.849557f);p+=.15f*z.motion*std::sin(float(m.time%period)/float(period)*6.28318531f+layer*1.57079633f);}
    if(z.mask&32u){uint32_t x=(m.launchOrdinal[layer]+1u)*0x9e3779b9u+uint32_t(layer+1)*0x85ebca6bu;x^=x>>16;x*=0x7feb352du;x^=x>>15;x*=0x846ca68bu;x^=x>>16;
        p+=.22f*z.scatter*(float(x>>8)*(2.f/16777215.f)-1.f);}
    return mosaicClamp(p,0.f,1.f);
}
static inline int formWeightedLayer(const GranularState* s,const float* weights,float* deficit){
    const auto& m=s->mosaic;float sum=0,best=-1e30f;int result=-1;
    for(int n=0;n<4;++n){const int j=(n+m.layerCursor)%4;const auto& v=s->voice[j];if(!v.enabled||v.euclid_muted||weights[j]<=.001f){deficit[j]=0;continue;}
       sum+=weights[j];deficit[j]+=weights[j];if(deficit[j]>best){best=deficit[j];result=j;}}
    if(result>=0)deficit[result]-=sum;return result;
}
static bool mosaicTryLaunch(GranularState* s,MosaicAttemptClock& c,int multiplierTwice,bool event,float weight=1.f) {
    auto& m=s->mosaic;
    if(!mosaicDue(c,m.time,m.period,multiplierTwice,event))return false;
    if(m.counts[0]>=9||(m.formEnabled&&m.activeCount>=formBudget(s)))return false;
    if(m.formEnabled&&weight<1.f){m.mosaicAdmission+=weight;if(m.mosaicAdmission<1.f)return false;m.mosaicAdmission-=1.f;}
    int slot=0;while(slot<10&&m.fragment[slot].length)++slot;if(slot==10)return false;
    int layer=m.localOffsets?formWeightedLayer(s,m.localMosaic,m.mosaicDeficit):-1;
    if(!m.localOffsets)for(int n=0;n<4;++n){const int i=(n+m.layerCursor)%4;const auto& v=s->voice[i];if(v.enabled&&!v.euclid_muted){layer=i;break;}}
    if(layer<0)return false;
    ++m.attempts;c.last=m.time;
    int offset=m.period;
    if(!event){const uint32_t word=mosaicNextWord(m);offset=int(float(word)*(2.f/1073741824.f))*m.period;}
    uint64_t marker=0;
    if(!history_recent_marker(s,0,marker)){++m.rejected;return false;}
    const uint64_t written=s->history.frames_written;
    const auto& vp=s->voice[layer];
    // First four families retain the measured slot pattern exactly.
    // Fifths and Custom are independent Kesshō extensions.
    static constexpr int families[6][10]={{1,0,1,0,1,0,1,0,1,0},{3,0,3,0,3,0,3,0,3,0},{1,1,1,1,1,1,1,1,1,1},{1,3,1,2,1,3,1,2,1,0},{0,4,0,5,4,0,1,4,0,5},{0,0,0,0,0,0,0,0,0,0}};
    static constexpr float rates[]={1.f,2.f,4.f,.5f,1.49830708f,.74915354f};
    const float rate=m.layerRate[layer]>0.f?m.layerRate[layer]:rates[families[m.variant][slot]];
    int length=mosaicMax(m.period,2*m.spliceLength);
    const int minimum=rate>=3.999f?int(s->sample_rate*.2f):rate>=1.999f?int(s->sample_rate*.1f):0;
    while(length<minimum)length*=2;
    if(m.advancedLayers)length=formLength(s,layer,length);
    const uint64_t ageLimit=uint64_t(m.ageSamples);
    const uint64_t usable=history_available(s)<ageLimit?history_available(s):ageLimit;
    const uint64_t oldest=written-usable;
    const bool reverse=m.advancedLayers?formReverse(s,layer):vp.reverse;
    const uint64_t reverseGuard=reverse?uint64_t(m.spliceLength):0;
    const uint64_t forwardGuard=reverse?0:uint64_t(m.spliceLength);
    // Completed historical segment ending at or before marker-offset. Reserve
    // the alternate splice samples; never clamp invalid history to a different pitch.
    const uint64_t needed=uint64_t(offset)+reverseGuard+uint64_t(length);
    uint64_t first=0;bool safeSplice=false;
    if(m.advancedLayers&&(m.layers[layer].mask&50u)){
        // The entire chosen window and splice are already recorded. Position
        // is a relative region of retained history, never a future pointer.
        if(usable<uint64_t(length)){++m.rejected;return false;}
        const uint64_t latest=written-uint64_t(length);
        const uint64_t from=marker+1>=needed?marker+1-needed:oldest;
        const float rel=latest>oldest?float(double(mosaicClamp(float(double(from)-double(oldest)),0.f,float(latest-oldest)))/double(latest-oldest)):0.f;
        first=oldest+uint64_t(double(latest-oldest)*formPosition(s,layer,rel));safeSplice=true;
    }else if(marker+1<needed||marker+1-needed<forwardGuard){
        // Cold recording: wait for a complete post-onset capture. This is a
        // disclosed causal Kessho policy, not the vendor's early-marker behavior.
        first=marker;safeSplice=true;
        if(first<oldest||first+uint64_t(length)>written){++m.rejected;return false;}
    }else{
        first=marker+1-needed;
        if(first<oldest+forwardGuard||first+uint64_t(length)+reverseGuard>written){++m.rejected;return false;}
    }
    auto& f=m.fragment[slot];f={};f.first=first;f.marker=m.time-(written-marker-1);f.length=length;f.layer=layer;f.shape=m.shape;f.reverse=reverse;f.safeSplice=safeSplice;f.rate=rate;f.age=float(written-marker-1);f.ageLimit=m.ageSamples;
    const float slotPan=(slot%2==0?-.3f:.3f);
    const float pan=mosaicClamp(vp.pan+slotPan,-1.f,1.f);
    f.panL=std::cos((pan+1.f)*float(M_PI)*.25f);f.panR=std::sin((pan+1.f)*float(M_PI)*.25f);
    f.panClass=slot%2==0?1:2;f.gainBase=(s->freeze?1.f:rate>=3.999f?.65f:rate>=1.999f?.75f:1.f)*.5f;f.gain=vp.gain*f.gainBase;
    if(m.formEnabled)formCommitLayer(m,f);formRegister(m,f);++m.launches;m.layerCursor=(layer+1)%4;
    s->last_grain_pos[layer]=float(f.first%uint64_t(s->buffer_size));
    // Existing visual event contract; no extra VST-specific second bus.
    Grain g{};g.position=s->last_grain_pos[layer];g.pan=pan;g.pitch_semi_start=12.f*std::log2(rate);g.playback_rate=f.reverse?-rate:rate;g.gain=f.gain;g.length=length;g.cloud_style=CLOUD_STYLE_MOSAIC;
    push_visual_event(s,layer,&g);
    return true;
}
static float formLayerRate(const MosaicScheduler& m,const VoiceParams& vp,int layer) {
    if(m.layerRate[layer]>0.f)return m.layerRate[layer];
    // Form-independent voicing, with scan/pitch as the editable layer offset.
    static constexpr float families[6][4]={{1.f,2.f,1.f,2.f},{1.f,.5f,1.f,.5f},{2.f,2.f,2.f,2.f},{1.f,2.f,.5f,4.f},{1.f,1.49830708f,.74915354f,2.f},{1.f,1.f,1.f,1.f}};
    return mosaicClamp(families[m.variant][layer]*vp.scan_rate*std::exp2(vp.pitch/12.f),.5f,4.f);
}
static bool formHistoryAudible(const MosaicScheduler& m,uint64_t first,int length) {
    if(!m.historyPeak)return true;
    for(uint64_t ch=first/128;ch<=(first+uint64_t(length)-1)/128;++ch)
        if(m.historyPeak[ch%uint64_t(m.historyPeakCapacity)]>1e-6f)return true;
    return false;
}
static bool formCompleteSource(GranularState* s,int layer,int length,uint64_t& first,bool related) {
    auto& m=s->mosaic;const auto& vp=s->voice[layer];const uint64_t written=s->history.frames_written;
    const uint64_t ageLimit=uint64_t(m.ageSamples),available=history_available(s);
    const uint64_t usable=available<ageLimit?available:ageLimit;
    if(usable<uint64_t(length))return false;
    const uint64_t earliest=written-usable,latest=written-uint64_t(length);
    const int previous=m.forestSlot[layer]-1;
    if(related&&previous>=0){const auto& old=m.fragment[previous];if(old.sourceRevision==m.sourceRevision[layer]&&old.first>=earliest&&old.first<=latest&&formHistoryAudible(m,old.first,length)){first=old.first;return true;}}
    // Link the new reader to the layer's retained capture region. Source interval
    // is complete before admission; the physical wrap remains independent.
    const float base=1.f-mosaicClamp(float(vp.slice)/15.f,0.f,1.f);
    const float relative=m.advancedLayers?formPosition(s,layer,base):base;
    first=earliest+uint64_t(double(latest-earliest)*relative);return formHistoryAudible(m,first,length);
}
static bool formStartReader(GranularState* s,int kind,int layer,int length,float rate,float weight,bool related) {
    auto& m=s->mosaic;if(m.activeCount>=formBudget(s))return false;
    const int begin=kind==1?10:56,end=kind==1?56:64;
    // Keep at least one prepared paired handover per layer out of the dense cloud budget.
    if(kind==1&&m.activeCount>=formBudget(s)-4)return false;
    int slot=begin;while(slot<end&&m.fragment[slot].length)++slot;if(slot==end)return false;
    uint64_t first;if(!formCompleteSource(s,layer,length,first,related))return false;
    auto& f=m.fragment[slot];const auto& vp=s->voice[layer];f={};f.kind=kind;f.first=first;f.marker=m.time;f.length=length;f.rate=rate;f.layer=layer;f.reverse=m.advancedLayers?formReverse(s,layer):vp.reverse;f.safeSplice=true;
    f.ageLimit=m.ageSamples;f.age=0;f.shape=kind==1?m.shape:0;f.attackFrames=m.formFadeFrames;
    f.spliceSamples=mosaicMin(length/2,mosaicMax(1,int(s->sample_rate*(.004f+.021f*m.shapeValue))));
    const float pan=mosaicClamp(vp.pan,-1.f,1.f);f.panL=std::cos((pan+1.f)*float(M_PI)*.25f);f.panR=std::sin((pan+1.f)*float(M_PI)*.25f);
    f.gainBase=kind==1?.35f*std::sqrt(weight):.5f;f.gain=vp.gain*f.gainBase;
    if(kind==2){const int old=m.forestSlot[layer]-1;if(old>=0){auto& prior=m.fragment[old];const float physical=prior.reverse?float(prior.length-1)-prior.position:prior.position;const float norm=mosaicClamp(physical/float(prior.length),0.f,.999999f);f.position=f.reverse?float(length-1)-norm*float(length):norm*float(length);f.position=mosaicClamp(f.position,0.f,float(length)-.0001f);formStop(prior,m.formFadeFrames);}m.forestSlot[layer]=slot+1;++m.forestLaunches;}
    else ++m.cloudLaunches;
    formCommitLayer(m,f);formRegister(m,f);s->last_grain_pos[layer]=float(first%uint64_t(s->buffer_size));
    Grain g{};g.position=s->last_grain_pos[layer];g.pan=pan;g.pitch_semi_start=12.f*std::log2(rate);g.playback_rate=f.reverse?-rate:rate;g.gain=f.gain;g.length=length;g.cloud_style=CLOUD_STYLE_CLASSIC;
    push_visual_event(s,layer,&g);return true;
}
static void formSchedule(GranularState* s,float cloudWeight,float forestWeight,const float* rates) {
    auto& m=s->mosaic;
    if(cloudWeight>.001f)m.cloudPhase+=(8.f+48.f*m.activity)*cloudWeight/s->sample_rate;
    if(m.cloudPhase>=1.f){
        m.cloudPhase-=1.f;
        if(m.localOffsets){const int layer=formWeightedLayer(s,m.localCloud,m.cloudDeficit);
            if(layer>=0){const auto& vp=s->voice[layer];const float sz=mosaicClamp(vp.grain_size*(.6f+m.timeMs/250.f),20.f,400.f);
              const int length=formLength(s,layer,mosaicMax(2*m.spliceLength,int(sz*s->sample_rate*.001f)));
              if(formStartReader(s,1,layer,length,rates[layer],m.localCloud[layer],false))m.layerCursor=(layer+1)%4;}}
        else for(int n=0;n<4;++n){const int layer=(m.layerCursor+n)%4;const auto& vp=s->voice[layer];if(!vp.enabled||vp.euclid_muted)continue;
            const float size=mosaicClamp(vp.grain_size*(.6f+m.timeMs/250.f),20.f,400.f);
            const int length=formLength(s,layer,mosaicMax(2*m.spliceLength,int(size*s->sample_rate*.001f)));
            if(formStartReader(s,1,layer,length,rates[layer],cloudWeight,false)){m.layerCursor=(layer+1)%4;break;}
        }
    }
    for(int layer=0;layer<4;++layer){
        const auto& vp=s->voice[layer];const int slot=m.forestSlot[layer]-1;
        const float localWeight=m.localOffsets?m.localForest[layer]:forestWeight;
        if(localWeight<.001f||!vp.enabled||vp.euclid_muted){if(slot>=0)formStop(m.fragment[slot],m.formFadeFrames);continue;}
        if(m.time<m.forestRetryAt[layer])continue;
        const float rate=rates[layer];
        const auto mode=formDirectionMode(m,layer);
        const bool changed=slot>=0&&(m.fragment[slot].rate!=rate||m.fragment[slot].directionMode!=mode||m.fragment[slot].layerRevision!=m.layerRevision[layer]||(mode!=3&&m.fragment[slot].reverse!=formReverse(s,layer)));
        if(!changed&&m.time<m.forestNext[layer]&&(slot<0||!m.fragment[slot].fadeLeft))continue;
        // At most a pair for any layer. Rapid changes wait for the in-flight fade.
        int count=0;for(int j=56;j<64;++j)if(m.fragment[j].length&&m.fragment[j].layer==layer)++count;
        if(count>=2){m.forestRetryAt[layer]=m.time+uint64_t(s->sample_rate*.01f);continue;}
        const int length=formLength(s,layer,mosaicMax(2*m.spliceLength,int(mosaicClamp(m.timeMs*4.f,120.f,4000.f)*s->sample_rate*.001f)));
        if(formStartReader(s,2,layer,length,rate,localWeight,changed)){
            const float seconds=m.layers[layer].mask&8u?m.layers[layer].renewal_ms*.001f:mosaicClamp(m.timeMs*.004f/(.15f+m.activity),.25f,8.f);
            m.forestNext[layer]=m.time+uint64_t(seconds*s->sample_rate);
        }else {if(slot>=0&&!s->freeze){const auto& f=m.fragment[slot];const uint64_t usable=history_available(s),written=s->history.frames_written;
            if(f.first<written-usable)formStop(m.fragment[slot],m.formFadeFrames);}
            // Retry on a bounded cadence while the chosen region has no completed sound.
            m.forestRetryAt[layer]=m.time+uint64_t(s->sample_rate*.02f);m.forestNext[layer]=m.forestRetryAt[layer];
        }
    }
}
static inline void mosaicRecord(GranularState* s,float l,float r) {
    if(s->prev_freeze&&!s->freeze)s->unfreeze_fade=KESSHO_UNFREEZE_XFADE_SAMPLES;
    s->prev_freeze=s->freeze;
    if(s->freeze)return;
    if(s->unfreeze_fade>0){const float k=1.f-float(s->unfreeze_fade)/float(KESSHO_UNFREEZE_XFADE_SAMPLES);l=s->buffer_l[s->write_pos]*(1.f-k)+l*k;r=s->buffer_r[s->write_pos]*(1.f-k)+r*k;--s->unfreeze_fade;}
    s->buffer_l[s->write_pos]=l;s->buffer_r[s->write_pos]=r;
    auto& m=s->mosaic;if(m.historyPeak){const uint64_t frame=s->history.frames_written;float& peak=m.historyPeak[(frame/128)%uint64_t(m.historyPeakCapacity)];if(frame%128==0)peak=0.f;const float level=std::fabs(l)>std::fabs(r)?std::fabs(l):std::fabs(r);if(level>peak)peak=level;}
    if(++s->write_pos==s->buffer_size)s->write_pos=0;
    ++s->history.frames_written;
}
template<bool kPlanarIo>static void mosaicProcess(GranularState* s,int n,const float* inL,const float* inR,float* outL,float* outR) {
    auto& m=s->mosaic;
    const int activity=mosaicMin(3,int(m.activity*3.f+.5f));
    float rates[4]{};if(m.formEnabled)for(int j=0;j<4;++j){const auto& v=s->voice[j];rates[j]=formLayerRate(m,v,j);m.gainTarget[j]=v.gain;
        const float offsets[]={0.f,-.3f,.3f};for(int c=0;c<3;++c){const float p=mosaicClamp(v.pan+offsets[c],-1.f,1.f);m.panTargetL[j][c]=std::cos((p+1.f)*float(M_PI)*.25f);m.panTargetR[j][c]=std::sin((p+1.f)*float(M_PI)*.25f);}}

    m.lastBlockSize=n;
    for(int i=0;i<n;++i){
        const float a=mosaicClean(kPlanarIo?inL[i]:s->input_buf[2*i]);
        const float b=mosaicClean(kPlanarIo?inR[i]:s->input_buf[2*i+1]);
        ++m.time;mosaicRecord(s,a,b);
        bool event=mosaicDetectorTick(m,s->sample_rate,a,b,s->freeze)&&history_mark_latest(s);
        if(event)m.lastMarkerTime=m.time;
        // New Form only: renew a sustained recording that would otherwise lose its
        // last transient marker during a long morph. Reference event policy stays intact.
        const uint64_t renewal=uint64_t(mosaicClamp(m.ageSamples*.5f,.151f*s->sample_rate,2.f*s->sample_rate));
        if(m.formEnabled&&!s->freeze&&!event&&m.detectorB>1e-4f&&m.time-m.lastMarkerTime>=renewal&&history_mark_latest(s)){
            m.lastMarkerTime=m.time;++m.renewalCaptures;event=true;
        }
        // Base attempt then ordered shared extra opportunities. The two extras
        // deliberately do not have independent clocks.
        float mosaicWeight=1.f,cloudWeight=0.f,forestWeight=0.f;
        if(m.formEnabled){
            m.form+=(m.formTarget-m.form)*m.formSmooth;if(std::fabs(m.formTarget-m.form)<1e-5f)m.form=m.formTarget;
            mosaicWeight=mosaicClamp(1.f-2.f*m.form,0.f,1.f);forestWeight=mosaicClamp(2.f*m.form-1.f,0.f,1.f);cloudWeight=1.f-mosaicWeight-forestWeight;
            if(m.localOffsets){float am=0,ac=0,af=0;int enabled=0;bool retained=false;
                for(int j=0;j<4;++j){const float target=m.layers[j].mask&64u?m.layers[j].offset:0.f;
                    m.offsetSmooth[j]+=(target-m.offsetSmooth[j])*m.formSmooth;
                    if(std::fabs(target-m.offsetSmooth[j])<1e-5f)m.offsetSmooth[j]=target;
                    retained|=(m.layers[j].mask&64u)!=0||m.offsetSmooth[j]!=0.f;
                    const float local=mosaicClamp(m.form+m.offsetSmooth[j],0.f,1.f);
                    m.localMosaic[j]=mosaicClamp(1.f-2.f*local,0.f,1.f);m.localForest[j]=mosaicClamp(2.f*local-1.f,0.f,1.f);m.localCloud[j]=1.f-m.localMosaic[j]-m.localForest[j];
                    if(s->voice[j].enabled&&!s->voice[j].euclid_muted){am+=m.localMosaic[j];ac+=m.localCloud[j];af+=m.localForest[j];++enabled;}}
                if(retained&&enabled){mosaicWeight=am/enabled;cloudWeight=ac/enabled;forestWeight=af/enabled;}
                if(!retained){m.localOffsets=false;for(int j=0;j<4;++j)m.mosaicDeficit[j]=m.cloudDeficit[j]=0.f;}
            }

        }
        if(mosaicWeight>.001f){mosaicTryLaunch(s,m.base,2,event,mosaicWeight);
            if(activity>=2)mosaicTryLaunch(s,m.extra,1,event,mosaicWeight);
            if(activity>=3)mosaicTryLaunch(s,m.extra,3,event,mosaicWeight);}
        if(m.formEnabled)formSchedule(s,cloudWeight,forestWeight,rates);
        float l=0.f,r=0.f;
        const float forestGain=std::sqrt(forestWeight);
        uint64_t readers=m.activeMask;while(readers){const unsigned j=unsigned(__builtin_ctzll(readers));readers&=readers-1;mosaicRenderFragment(s,m.fragment[j],l,r,m.localOffsets?std::sqrt(m.localForest[m.fragment[j].layer]):forestGain);}
        if(m.formEnabled){
            // Bipolar spectral balance: neutral is exact, dark blends toward lowpass,
            // bright blends toward highpass. The local echo remains one separate path.
            m.filterToneCurrent+=(m.filterTone-m.filterToneCurrent)*m.layerSmooth;
            m.filterCoeff+=(m.filterCoeffTarget-m.filterCoeff)*m.layerSmooth;
            m.filterLowL+=m.filterCoeff*(l-m.filterLowL);m.filterLowR+=m.filterCoeff*(r-m.filterLowR);
            if(m.filterToneCurrent<0.f){l+=(l-m.filterLowL)*m.filterToneCurrent;r+=(r-m.filterLowR)*m.filterToneCurrent;}
            else if(m.filterToneCurrent>0.f){l-=m.filterLowL*m.filterToneCurrent;r-=m.filterLowR*m.filterToneCurrent;}
        }
        m.preEchoL[i]=clampf(sanitize(fast_tanh(l*s->dry_wet)),-1.f,1.f);m.preEchoR[i]=clampf(sanitize(fast_tanh(r*s->dry_wet)),-1.f,1.f);
        mosaicEchoTick(m.echo,l,r);
        l=clampf(sanitize(fast_tanh(l*s->dry_wet)),-1.f,1.f);r=clampf(sanitize(fast_tanh(r*s->dry_wet)),-1.f,1.f);
        if constexpr(kPlanarIo){outL[i]=l;outR[i]=r;}else{s->output_buf[2*i]=l;s->output_buf[2*i+1]=r;}
    }
}
