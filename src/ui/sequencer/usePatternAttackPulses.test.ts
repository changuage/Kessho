import assert from 'node:assert/strict';
import test from 'node:test';
import { PRODUCT_INTERACTION_EVENT as event, PRODUCT_INTERACTION_ORIGIN as origin, PRODUCT_INTERACTION_PARENT as parent, PRODUCT_INTERACTION_TAP as tap, type ProductInteractionEvent } from '../../audio/productInteractionVocabulary';
import { clearPatternAttackBankReceipts, hasPatternAttackDemand, publishProductInteractionEvents, recordPatternAttackBankReceipt, subscribePatternAttackDemand, subscribePatternAttackEvents, subscribeProductInteractionEvents } from '../../audio/productInteractionEventStore';
import { acceptsPatternAttack, decodePatternAttack, type PatternAttackScope } from './usePatternAttackPulses';

const partId = 0xffee7788;
const revision = 2 ** 48 + 0xffaabb * 0x1000000 + 0x123456;
const wire: ProductInteractionEvent = { type: event.patternAttack, origin: origin.sequencer, parent: parent.synths, child: partId, tap: tap.postSource,
  flags: 6 | (31 << 8) | (17 << 13) | (3 << 18) | (1 << 20), sampleFrame: 5234567, value: 0x123456, strength: 0xffaabb };

test('actual pattern metadata preserves stable uint32 identity, exact safe revision and cell independently of trigger', () => {
  const pulse = decodePatternAttack(wire)!;
  assert.deepEqual(pulse, { lane: 5, partId, variation: 3, step: 31, cell: 17, revision, sampleFrame: 5234567 });
  const scope = { lane: 5, partId, variation: 3, bank: {} } as PatternAttackScope;
  clearPatternAttackBankReceipts();
  assert.equal(acceptsPatternAttack(pulse,scope,'old'), false);
  recordPatternAttackBankReceipt(partId,revision,'old');
  assert.equal(acceptsPatternAttack(pulse,scope,'old'), true);
  assert.equal(acceptsPatternAttack(pulse,scope,'new edit'), false);
  assert.equal(acceptsPatternAttack(pulse,{...scope,lane:4},'old'), false);
  assert.equal(acceptsPatternAttack(pulse,{...scope,partId:8},'old'), false);
  assert.equal(acceptsPatternAttack(pulse,{...scope,variation:2},'old'), false);
  recordPatternAttackBankReceipt(partId,revision+1,'new edit');
  assert.equal(acceptsPatternAttack(pulse,scope,'old'), false);
  assert.equal(acceptsPatternAttack(pulse,scope,'new edit'), false);
  clearPatternAttackBankReceipts();
  for (const bad of [{flags:0},{child:0},{origin:origin.manual},{type:event.voiceTriggered},{value:0.1},{strength:0x1000000},{sampleFrame:-1}]) {
    assert.equal(decodePatternAttack({...wire,...bad}),null);
  }
});

test('pattern-only subscribers demand the fixed event stream independently, leave ordinary listeners unchanged', () => {
  let changes=0; const demand=subscribePatternAttackDemand(()=>changes++);
  const ordinary: ProductInteractionEvent[]=[];const rendered: ProductInteractionEvent[]=[];
  const unsubscribeOrdinary=subscribeProductInteractionEvents(values=>ordinary.push(...values));
  assert.equal(hasPatternAttackDemand(),false);
  const a=subscribePatternAttackEvents(values=>rendered.push(...values));
  const b=subscribePatternAttackEvents(()=>{});
  assert.equal(hasPatternAttackDemand(),true);assert.equal(changes,1);
  const voice={...wire,type:event.voiceTriggered,child:1};
  publishProductInteractionEvents([voice,wire]);
  assert.deepEqual(ordinary,[voice]);assert.deepEqual(rendered,[wire]);
  a();assert.equal(changes,1);b();assert.equal(changes,2);assert.equal(hasPatternAttackDemand(),false);
  unsubscribeOrdinary();demand();
});

test('canonical pattern receipt signature is stable under harmless property order but rejects edited notes', async () => {
  const { patternAttackBankSignature } = await import('../../audio/product/patternAttackBankSignature');
  const { autoPrintSynthSequenceVariation, createRestNotesCell, normalizeSynthSequenceVariationBank } = await import('./synthSequenceVariations');
  const result = autoPrintSynthSequenceVariation({
    phraseBeats: 4, targetVariation: 'A', bank: null,
    baseLane: { overrides: {}, state: { clockDiv: '1/8', swing: 0, linked: false } },
    notes: [{ onsetBeats: 0.485, durationBeats: 0.25, pitch: 60, velocity: 0.5 }],
  });
  assert.equal(result.accepted,true);
  assert.ok(result.bank);
  const a = patternAttackBankSignature(result.bank);
  const reordered = JSON.parse(JSON.stringify(result.bank, (_k,v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).reverse()) : v));
  assert.equal(patternAttackBankSignature(reordered),a);
  assert.equal(patternAttackBankSignature(normalizeSynthSequenceVariationBank(result.bank)),a);
  const edited = structuredClone(result.bank);
  edited.variations.A!.cells[0] = createRestNotesCell();
  assert.notEqual(patternAttackBankSignature(edited),a);
  assert.equal(patternAttackBankSignature(null),null);
});
