import assert from 'node:assert/strict';
import test from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_STATE } from '../ui/state';
import { newStudioSession } from '../ui/creativeFx/studioSession';
import { StudioAuthoringStatus, studioAuthoringUiStatus, compareStudioAuthoringProjection } from './studioAuthoringUi';
import { projectStudioAuthoringData } from './studioAuthoringCompatibility';
import { extractCascade } from './codec';

test('original FX warning is passive and save-only; disabled legacy has nonblocking omission text',()=>{
 const legacy={...structuredClone(DEFAULT_STATE),granularFormV1:undefined,reverbCharacterV1:undefined,delayStudioV1:undefined,textureModel:'legacy' as const,
  granularEnabled:true,reverbEnabled:true,delayAEnabled:false,granularDelayEnabled:false,degradeEnabled:false,driftEnabled:false,erosionEnabled:false};
 const before=structuredClone(legacy),active=studioAuthoringUiStatus('state','global',legacy,true);
 assert.equal(active.blocked,true);assert.match(active.message,/Granular \(Form\)/);assert.match(active.message,/Reverb \(Character\)/);
 assert.match(active.omissionMessage,/Delay A\/B/);assert.match(active.omissionMessage,/Texture/);
 const activeHtml=renderToStaticMarkup(<StudioAuthoringStatus state={legacy} enabled/>);assert.match(activeHtml,/playback available/);assert.match(activeHtml,/aria-live="polite"/);assert.doesNotMatch(activeHtml,/<button|role="alert"/);
 const off={...legacy,granularEnabled:false,reverbEnabled:false};const allOff=studioAuthoringUiStatus('state','global',off,true);assert.equal(allOff.blocked,false);assert.equal(allOff.omissions.length,4);
 assert.match(renderToStaticMarkup(<StudioAuthoringStatus state={off} enabled/>),/New saves omit/);
 assert.equal(studioAuthoringUiStatus('source','granular',off,true).blocked,true);
 assert.equal(studioAuthoringUiStatus('source','synth',off,true).blocked,false);
 assert.equal(renderToStaticMarkup(<StudioAuthoringStatus state={legacy} enabled={false}/>),'');
 assert.equal(renderToStaticMarkup(<StudioAuthoringStatus state={newStudioSession(legacy)} enabled/>),'');
 assert.deepEqual(legacy,before);
});


test('dirty comparison omits intentionally absent Original controls only for actual sparse saved revision',()=>{
 const live={...newStudioSession(DEFAULT_STATE),granularFormV1:undefined,granularEnabled:false,granularBufferSeconds:32};
 const authored=extractCascade(live,4,'global'),stored=projectStudioAuthoringData('state','global',authored).data;
 const recall={...stored,granularBufferSeconds:DEFAULT_STATE.granularBufferSeconds,padNoiseLevel:0.15};
 // Actual ordinary L4 extraction can omit derived defaults. A canonical
 // rehydration is not the exact authored shape and must not make it dirty.
 delete stored.padNoiseLevel;delete authored.padNoiseLevel;
 const compared=compareStudioAuthoringProjection('state','global',stored,recall,authored,true)!;
 assert.deepEqual(compared[0],compared[1]);
 const edited=compareStudioAuthoringProjection('state','global',stored,recall,{...authored,padNoiseLevel:0.51},true)!;
 assert.notDeepEqual(edited[0],edited[1]);
 assert.equal(compareStudioAuthoringProjection('state','global',authored,recall,authored,true),null);
 assert.equal(compareStudioAuthoringProjection('state','global',stored,recall,{...authored,granularEnabled:true},true),null);
 assert.equal(compareStudioAuthoringProjection('state','global',stored,recall,authored,false),null);
});
