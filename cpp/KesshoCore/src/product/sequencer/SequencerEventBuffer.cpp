#include "../KesshoProductEngineInternal.h"

  void KesshoProductEngine::clearStepOverride(LaneStepState& lane, uint32_t step) {
  if (step < 32u) {
    const uint32_t bit = 1u << step;
    lane.step_override_set_low &= ~bit;
    lane.step_override_value_low &= ~bit;
    return;
  }
  const uint32_t bit = 1u << (step - 32u);
  lane.step_override_set_high &= ~bit;
  lane.step_override_value_high &= ~bit;
}

  void KesshoProductEngine::clearPendingRatchets(LaneState& lane) {
  lane.pending_ratchet_count = 0u;
}

  void KesshoProductEngine::clearPendingArpRatchets(LaneState& lane, uint64_t from_sample) {
  uint32_t write_index = 0u;
  for (uint32_t read_index = 0u; read_index < lane.pending_ratchet_count; ++read_index) {
    const PendingRatchetEvent& pending = lane.pending_ratchets[read_index];
    if (pending.arp_step_index != UINT32_MAX && pending.absolute_sample >= from_sample) continue;
    lane.pending_ratchets[write_index++] = pending;
  }
  lane.pending_ratchet_count = write_index;
}

  void KesshoProductEngine::resetSequencerLaneRuntime(
      LaneState& lane,
      bool wait_for_join_boundary,
      bool preserve_pending_non_arp) {
  lane.candidate_hit_count = 0u;
  lane.last_candidate_grid_frame = 0u;
  lane.emitted_hit_count = 0u;
  lane.audible_hit_count = 0u;
  lane.audible_trigger_step = 0u;
  lane.last_emitted_morph_valid = false;
  lane.last_emitted_morph = 0.0f;
  lane.last_emitted_distance_valid = false;
  lane.last_emitted_distance = 0.0f;
  lane.last_emitted_expression_valid = false;
  lane.last_emitted_expression = 1.0f;
  lane.last_emitted_drum_voice = DRUM_NUM_VOICE_TYPES;
  lane.last_emitted_sample_frame = 0u;
  lane.arp.cursor = 0u;
  lane.arp.current_step = 0u;
  lane.arp.next_event_sample = 0u;
  lane.arp.runtime_initialized = false;
  lane.sequencer_runtime_sample_frame = 0u;
  lane.sequencer_start_sample_frame = 0;
  lane.sequencer_runtime_initialized = false;
  lane.sequencer_join_pending = wait_for_join_boundary;
  lane.sequencer_variation_preactivated = false;
  lane.evolve_runtime.initialized = false;
  // Output gating is independent of cursor initialization and variation changes.
  // On Stop the UI's requested unmute becomes the state for the next Start.
  if (!transport.running && lane.pending_unmute_quantization != 0u) {
    lane.pending_unmute_quantization = 0u;
    lane.muted = false;
  }
  if (wait_for_join_boundary) lane.variation_runtime.next_boundary_frame = UINT64_MAX;
  lane.anchor_walker.cursor_degree = 0;
  lane.anchor_walker.cursor_midi = lane.anchor_walker.manual_anchor_midi;
  lane.anchor_walker.cursor_valid = false;
  lane.anchor_walker.anchor_midi = lane.anchor_walker.manual_anchor_midi;
  lane.anchor_walker.anchor_valid = false;
  lane.anchor_walker.gesture_held = false;
  lane.anchor_walker.held_gesture_delta = 0;
  lane.anchor_walker.held_gesture_velocity = 1.0f;
  lane.anchor_walker.gesture_started_sample = 0u;
  lane.anchor_walker.next_gesture_walk_sample = 0u;
  lane.anchor_walker.pending_gesture_steps = 0u;
  lane.anchor_walker.previous_cursor_midi = lane.anchor_walker.manual_anchor_midi;
  lane.anchor_walker.last_gesture_delta = 0;
  lane.anchor_walker.boundary_event = 0u;
  lane.anchor_walker.last_output_count = 0u;
  for (uint32_t output_index = 0u; output_index < kMaxAnchorWalkerLayers; ++output_index) {
    lane.anchor_walker.last_output_midis[output_index] = 0.0f;
    lane.anchor_walker.last_output_velocities[output_index] = 0.0f;
    lane.anchor_walker.last_output_source_ids[output_index] = 0u;
  }
  lane.anchor_walker.runtime_sample_frame = 0u;
  lane.anchor_walker.next_walk_sample = 0u;
  lane.anchor_walker.runtime_initialized = false;
  lane.orbit.runtime_sample_frame = 0u;
  lane.orbit.runtime_initialized = false;
  lane.orbit.prev_base_angle = lane.orbit.base_angle;
  for (uint32_t i = 0u; i < kMaxOrbitSequencerNotes; ++i) {
    lane.orbit.notes[i].prev_angle = lane.orbit.notes[i].angle;
    lane.orbit.notes[i].flash = 0.0f;
  }
  if (preserve_pending_non_arp) {
    clearPendingArpRatchets(lane);
  } else {
    clearPendingRatchets(lane);
  }
}

  bool KesshoProductEngine::stepMaskHas(uint32_t low, uint32_t high, uint32_t step) const {
  if (step < 32u) {
    return (low & (1u << step)) != 0u;
  }
  return (high & (1u << (step - 32u))) != 0u;
}

  void KesshoProductEngine::setStepMask(uint32_t& low, uint32_t& high, uint32_t step) {
  if (step < 32u) {
    low |= 1u << step;
    return;
  }
  high |= 1u << (step - 32u);
}

  void KesshoProductEngine::clearStepMask(uint32_t& low, uint32_t& high, uint32_t step) {
  if (step < 32u) {
    low &= ~(1u << step);
    return;
  }
  high &= ~(1u << (step - 32u));
}

  float KesshoProductEngine::stepFloatValue(
      uint32_t step,
      uint32_t low,
      uint32_t high,
      const float values[64],
      float fallback) const {
  return stepMaskHas(low, high, step) ? values[step] : fallback;
}

  float KesshoProductEngine::stepFloatRangeValue(
      uint32_t step,
      uint32_t low,
      uint32_t high,
      const float values[64],
      uint32_t range_low,
      uint32_t range_high,
      const float range_maxes[64],
      float fallback,
      uint32_t sample_seed) const {
  const uint32_t range_step = stepMaskHas(range_low, range_high, 0u) ? 0u : step;
  if (stepMaskHas(range_low, range_high, range_step)) {
    const float min_value = std::min(values[range_step], range_maxes[range_step]);
    const float max_value = std::max(values[range_step], range_maxes[range_step]);
    return min_value + hashUnit(sample_seed ^ (range_step * 374761393u)) * (max_value - min_value);
  }
  return stepFloatValue(step, low, high, values, fallback);
}

  uint32_t KesshoProductEngine::stepU32Value(
      uint32_t step,
      uint32_t low,
      uint32_t high,
      const uint32_t values[64],
      uint32_t fallback) const {
  return stepMaskHas(low, high, step) ? values[step] : fallback;
}

  void KesshoProductEngine::setStepOverride(LaneStepState& lane, uint32_t step, bool enabled) {
  if (step < 32u) {
    const uint32_t bit = 1u << step;
    lane.step_override_set_low |= bit;
    if (enabled) {
      lane.step_override_value_low |= bit;
    } else {
      lane.step_override_value_low &= ~bit;
    }
    return;
  }
  const uint32_t bit = 1u << (step - 32u);
  lane.step_override_set_high |= bit;
  if (enabled) {
    lane.step_override_value_high |= bit;
  } else {
    lane.step_override_value_high &= ~bit;
  }
}

  void KesshoProductEngine::clearLaneStepOverrides(LaneState& lane) {
  lane.step_override_set_low = 0;
  lane.step_override_set_high = 0;
  lane.step_override_value_low = 0;
  lane.step_override_value_high = 0;
  lane.probability_override_set_low = 0;
  lane.probability_override_set_high = 0;
  lane.ratchet_override_set_low = 0;
  lane.ratchet_override_set_high = 0;
  lane.trig_condition_override_set_low = 0;
  lane.trig_condition_override_set_high = 0;
  lane.midi_note_override_set_low = 0;
  lane.midi_note_override_set_high = 0;
  lane.expression_override_set_low = 0;
  lane.expression_override_set_high = 0;
  lane.expression_range_set_low = 0;
  lane.expression_range_set_high = 0;
  lane.morph_override_set_low = 0;
  lane.morph_override_set_high = 0;
  lane.morph_range_set_low = 0;
  lane.morph_range_set_high = 0;
  lane.distance_override_set_low = 0;
  lane.distance_override_set_high = 0;
  lane.distance_range_set_low = 0;
  lane.distance_range_set_high = 0;
  lane.nudge_override_set_low = 0;
  lane.nudge_override_set_high = 0;
  for (StepValueSubLaneConfig& config : lane.step_value_configs) {
    config = {};
  }
}

  uint32_t KesshoProductEngine::stepFieldId(uint32_t field) const {
  return (field >> KESSHO_PRODUCT_STEP_FIELD_SHIFT) & KESSHO_PRODUCT_STEP_FIELD_ID_MASK;
}

  bool KesshoProductEngine::validStepFieldId(uint32_t field_id) const {
  return field_id < 9u;
}

  void KesshoProductEngine::applyStepFieldConfig(LaneState& lane, const KesshoProductEvent& event) {
  const uint32_t field_id = event.param_id & KESSHO_PRODUCT_STEP_FIELD_ID_MASK;
  if (!validStepFieldId(field_id)) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_EVENT;
    return;
  }

  StepValueSubLaneConfig& config = lane.step_value_configs[field_id];
  if ((event.flags & KESSHO_PRODUCT_STEP_TOGGLE_CLEAR_FIELD) != 0u ||
      (event.flags & KESSHO_PRODUCT_STEP_TOGGLE_ACTIVE) == 0u ||
      event.value < 0.5f) {
    config = {};
    telemetry.last_error_code = KESSHO_PRODUCT_OK;
    return;
  }

  config.enabled = true;
  config.steps = clampU32(static_cast<uint32_t>(std::lround(event.value2)), 1u, 64u);
  config.direction = clampU32(
      static_cast<uint32_t>(std::lround(event.value3)),
      KESSHO_PRODUCT_SUBLANE_DIRECTION_FORWARD,
      KESSHO_PRODUCT_SUBLANE_DIRECTION_PINGPONG);
  // value4 >= 0.5 advances by trigger steps; the default (0) advances by hits.
  config.follow_trigger_hits = event.value4 < 0.5f;
  telemetry.last_error_code = KESSHO_PRODUCT_OK;
}

  uint32_t KesshoProductEngine::subLaneStepForField(
      const LaneState& lane,
      uint32_t field,
      uint32_t trigger_step,
      int64_t absolute_step,
      uint64_t hit_count_phase) const {
  const uint32_t field_id = stepFieldId(field);
  if (!validStepFieldId(field_id)) {
    return trigger_step;
  }

  const auto* variation = activeVariationSnapshot(lane.variation_runtime);
  const bool variation_enabled = variation != nullptr && variationFieldEnabled(*variation, field_id);
  const bool enabled = variation_enabled ? true : lane.step_value_configs[field_id].enabled;
  if (!enabled || absolute_step < 0) {
    return trigger_step;
  }

  const uint32_t steps = variation_enabled
      ? clampU32(variation->sublane_steps[field_id], 1u, 64u)
      : clampU32(lane.step_value_configs[field_id].steps, 1u, 64u);
  const uint32_t direction = variation_enabled
      ? variation->sublane_directions[field_id]
      : lane.step_value_configs[field_id].direction;
  const bool follow_trigger_hits = variation_enabled
      ? (variation->sublane_follow_trigger_hits_mask & (1u << field_id)) != 0u
      : lane.step_value_configs[field_id].follow_trigger_hits;
  return variationCyclePosition(
      steps, direction, follow_trigger_hits ? hit_count_phase : static_cast<uint64_t>(trigger_step));
}

  void KesshoProductEngine::clearStepFieldOverride(LaneState& lane, uint32_t field, uint32_t step) {
  switch (field) {
    case KESSHO_PRODUCT_STEP_FIELD_PROBABILITY:
      clearStepMask(lane.probability_override_set_low, lane.probability_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_RATCHET:
      clearStepMask(lane.ratchet_override_set_low, lane.ratchet_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_TRIG_CONDITION:
      clearStepMask(lane.trig_condition_override_set_low, lane.trig_condition_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_MIDI_NOTE:
      clearStepMask(lane.midi_note_override_set_low, lane.midi_note_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_EXPRESSION:
      clearStepMask(lane.expression_override_set_low, lane.expression_override_set_high, step);
      clearStepMask(lane.expression_range_set_low, lane.expression_range_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_MORPH:
      clearStepMask(lane.morph_override_set_low, lane.morph_override_set_high, step);
      clearStepMask(lane.morph_range_set_low, lane.morph_range_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_DISTANCE:
      clearStepMask(lane.distance_override_set_low, lane.distance_override_set_high, step);
      clearStepMask(lane.distance_range_set_low, lane.distance_range_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_NUDGE:
      clearStepMask(lane.nudge_override_set_low, lane.nudge_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_TRIGGER:
    default:
      clearStepOverride(lane, step);
      break;
  }
}

void KesshoProductEngine::setStepFieldOverride(LaneState& lane, uint32_t field, uint32_t step, float value, float value2, uint32_t flags) {
  const bool is_range = (flags & KESSHO_PRODUCT_STEP_TOGGLE_RANGE_VALUE) != 0u;
  switch (field) {
    case KESSHO_PRODUCT_STEP_FIELD_PROBABILITY:
      lane.probability_overrides[step] = clampFloat(value, 0.0f, 1.0f);
      setStepMask(lane.probability_override_set_low, lane.probability_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_RATCHET:
      lane.ratchet_overrides[step] = clampU32(static_cast<uint32_t>(std::lround(value)), 1u, 8u);
      setStepMask(lane.ratchet_override_set_low, lane.ratchet_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_TRIG_CONDITION:
      lane.trig_condition_numerators[step] = clampU32(static_cast<uint32_t>(std::lround(value)), 1u, 16u);
      lane.trig_condition_denominators[step] = clampU32(static_cast<uint32_t>(std::lround(value2)), 1u, 16u);
      setStepMask(lane.trig_condition_override_set_low, lane.trig_condition_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_MIDI_NOTE:
      lane.midi_note_overrides[step] = clampFloat(value, -1.0f, 127.0f);
      setStepMask(lane.midi_note_override_set_low, lane.midi_note_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_EXPRESSION:
      lane.expression_overrides[step] = clampFloat(value, 0.0f, 1.0f);
      if (is_range) {
        lane.expression_range_maxes[step] = clampFloat(value2, 0.0f, 1.0f);
        setStepMask(lane.expression_range_set_low, lane.expression_range_set_high, step);
      } else {
        clearStepMask(lane.expression_range_set_low, lane.expression_range_set_high, step);
      }
      setStepMask(lane.expression_override_set_low, lane.expression_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_MORPH:
      lane.morph_overrides[step] = clampFloat(value, 0.0f, 1.0f);
      if (is_range) {
        lane.morph_range_maxes[step] = clampFloat(value2, 0.0f, 1.0f);
        setStepMask(lane.morph_range_set_low, lane.morph_range_set_high, step);
      } else {
        clearStepMask(lane.morph_range_set_low, lane.morph_range_set_high, step);
      }
      setStepMask(lane.morph_override_set_low, lane.morph_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_DISTANCE:
      lane.distance_overrides[step] = clampFloat(value, 0.0f, 1.0f);
      if (is_range) {
        lane.distance_range_maxes[step] = clampFloat(value2, 0.0f, 1.0f);
        setStepMask(lane.distance_range_set_low, lane.distance_range_set_high, step);
      } else {
        clearStepMask(lane.distance_range_set_low, lane.distance_range_set_high, step);
      }
      setStepMask(lane.distance_override_set_low, lane.distance_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_NUDGE:
      lane.nudge_overrides[step] = clampFloat(value, -1.0f, 1.0f);
      setStepMask(lane.nudge_override_set_low, lane.nudge_override_set_high, step);
      break;
    case KESSHO_PRODUCT_STEP_FIELD_TRIGGER:
    default:
      setStepOverride(lane, step, value >= 0.5f);
      break;
  }
}

  void KesshoProductEngine::applySequencerStepEvent(const KesshoProductEvent& event) {
  uint32_t lane_count = 0;
  LaneState* lanes = sequencerLanesForEvent(event, lane_count);
  if (lanes == nullptr) {
    return;
  }
  if (event.index >= lane_count) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_SEQUENCER_LANE;
    return;
  }

  LaneState& lane = lanes[event.index];
  if (event.flags == KESSHO_PRODUCT_STEP_HOME_CAPTURE_STATE) {
    // The host captured its authored home before posting this marker after
    // the actual lane writes. The marker must never modify a musical step.
    if (event.param_id == 0u) {
      telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_EVENT;
      return;
    }
    auto* changes = event.target_id == KESSHO_PRODUCT_SEQUENCER_SYNTH ?
        sequencer_ui_synth_changes : sequencer_ui_drum_changes;
    changes[event.index].home_capture_token = event.param_id;
    markSequencerUiStateChanged(event.target_id, event.index, KESSHO_PRODUCT_SEQUENCER_UI_CHANGE_HOME_CAPTURE);
    telemetry.last_error_code = KESSHO_PRODUCT_OK;
    return;
  }
  if (event.flags == KESSHO_PRODUCT_STEP_PATTERN_MASK) {
    // Restore the authored trigger pattern atomically without resetting the
    // running lane, touching its overrides or dropping scheduled ratchets.
    const auto valid_half = [](float x) {
      return x >= 0.0f && x <= 65535.0f && std::floor(x) == x;
    };
    if (!valid_half(event.value) || !valid_half(event.value2) ||
        !valid_half(event.value3) || !valid_half(event.value4)) {
      telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_EVENT;
      return;
    }
    // The full 32-bit part identity travels in the integer parameter, never
    // through a float. Reseed only if this scene actually replaces the part.
    if (lanes == synth_lanes && lane.random.part_id != event.param_id) {
      lane.random.part_id = event.param_id;
      resetRandomSlotRuntime(event.index);
      armRandomSlot(event.index);
    }
    lane.manual_step_mask_low = static_cast<uint32_t>(event.value) | (static_cast<uint32_t>(event.value2) << 16u);
    lane.manual_step_mask_high = static_cast<uint32_t>(event.value3) | (static_cast<uint32_t>(event.value4) << 16u);
    markSequencerUiStateChanged(event.target_id, event.index, KESSHO_PRODUCT_SEQUENCER_UI_CHANGE_STEP);
    telemetry.last_error_code = KESSHO_PRODUCT_OK;
    return;
  }
  const uint32_t field = event.flags & KESSHO_PRODUCT_STEP_FIELD_MASK;
  if ((event.flags & KESSHO_PRODUCT_STEP_TOGGLE_CLEAR_LANE) != 0u) {
    clearLaneStepOverrides(lane);
    markSequencerUiStateChanged(event.target_id, event.index, KESSHO_PRODUCT_SEQUENCER_UI_CHANGE_STEP);
    telemetry.last_error_code = KESSHO_PRODUCT_OK;
    return;
  }
  if (field == KESSHO_PRODUCT_STEP_FIELD_SUBLANE_CONFIG) {
    applyStepFieldConfig(lane, event);
    markSequencerUiStateChanged(event.target_id, event.index, KESSHO_PRODUCT_SEQUENCER_UI_CHANGE_STEP);
    return;
  }
  // Retired field ids (formerly PLAY_NOTE = 10) must not fall through to the trigger default.
  if (event.param_id >= 64u || stepFieldId(field) > 9u) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_EVENT;
    return;
  }

  uint32_t allowed_steps = lane.step_count;
  const uint32_t field_id = stepFieldId(field);
  if (field != KESSHO_PRODUCT_STEP_FIELD_TRIGGER &&
      validStepFieldId(field_id)) {
    const StepValueSubLaneConfig& config = lane.step_value_configs[field_id];
    if (config.enabled && config.steps > 0u) {
      allowed_steps = config.steps;
    }
  }
  if (allowed_steps == 0u || event.param_id >= allowed_steps) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_EVENT;
    return;
  }
  const uint32_t step = event.param_id;
  if ((event.flags & KESSHO_PRODUCT_STEP_TOGGLE_CLEAR_FIELD) != 0u) {
    clearStepFieldOverride(lane, field, step);
  } else if ((event.flags & KESSHO_PRODUCT_STEP_TOGGLE_ACTIVE) != 0u) {
    setStepFieldOverride(lane, field, step, event.value, event.value2, event.flags);
  } else {
    clearStepFieldOverride(lane, field, step);
  }
  markSequencerUiStateChanged(event.target_id, event.index, KESSHO_PRODUCT_SEQUENCER_UI_CHANGE_STEP);
  telemetry.last_error_code = KESSHO_PRODUCT_OK;
}

void KesshoProductEngine::applySynthArpConfigEvent(const KesshoProductEvent& event) {
  if (event.target_id != KESSHO_PRODUCT_SEQUENCER_SYNTH || event.index >= synth_lane_count) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_SEQUENCER_LANE;
    return;
  }
  LaneState& lane = synth_lanes[event.index];
  ProductArpPatternState& pending_arp = lane.pending_arp;
  pending_arp.enabled = event.value >= 0.5f;
  pending_arp.length = clampU32(
      static_cast<uint32_t>(std::lround(event.value2)),
      1u,
      kMaxProductArpSteps);
  pending_arp.rate = clampFloat(event.value3, 0.25f, 4.0f);
  if ((event.flags & KESSHO_PRODUCT_ARP_MUSICAL_CONFIG) != 0u) {
    pending_arp.active_mask = event.param_id & 0xffffu;
    pending_arp.reset_mask = static_cast<uint32_t>(std::lround(event.value4)) & 0xffffu;
  }
  pending_arp.flow = static_cast<ProductArpFlow>(event.flags & KESSHO_PRODUCT_ARP_FLOW_MASK);
  pending_arp.contour_mode = (event.flags & KESSHO_PRODUCT_ARP_CONTOUR_SEMITONE) != 0u
      ? ProductArpContourMode::Semitone
      : ProductArpContourMode::Pool;
  pending_arp.boundary_mode = static_cast<ProductArpBoundaryMode>(
      (event.flags & KESSHO_PRODUCT_ARP_BOUNDARY_MASK) >> KESSHO_PRODUCT_ARP_BOUNDARY_SHIFT);
  pending_arp.fixed_midi_mode =
      (event.flags & KESSHO_PRODUCT_ARP_FIXED_MIDI) != 0u ||
      (event.flags & KESSHO_PRODUCT_ARP_MUSICAL_CONFIG) == 0u;
  telemetry.last_error_code = KESSHO_PRODUCT_OK;
}

void KesshoProductEngine::applySynthArpStepEvent(const KesshoProductEvent& event) {
  if (event.target_id != KESSHO_PRODUCT_SEQUENCER_SYNTH || event.index >= synth_lane_count) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_SEQUENCER_LANE;
    return;
  }
  if (event.param_id >= kMaxProductArpSteps) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_EVENT;
    return;
  }
  LaneState& lane = synth_lanes[event.index];
  ProductArpPatternState& pending_arp = lane.pending_arp;
  const uint32_t bit = 1u << event.param_id;
  pending_arp.midi_notes[event.param_id] = clampFloat(event.value, -1.0f, 127.0f);
  pending_arp.contour[event.param_id] = clampInt(static_cast<int32_t>(std::lround(event.value3)), -12, 12);
  if ((event.flags & KESSHO_PRODUCT_ARP_STEP_RESET) != 0u) {
    pending_arp.reset_mask |= bit;
  } else {
    pending_arp.reset_mask &= ~bit;
  }
  if (event.value2 >= 0.5f && (!pending_arp.fixed_midi_mode || event.value >= 0.0f)) {
    pending_arp.active_mask |= bit;
  } else {
    pending_arp.active_mask &= ~bit;
  }
  telemetry.last_error_code = KESSHO_PRODUCT_OK;
}

void KesshoProductEngine::applyCommitSynthArpPatternEvent(const KesshoProductEvent& event) {
  if (event.target_id != KESSHO_PRODUCT_SEQUENCER_SYNTH || event.index >= synth_lane_count) {
    telemetry.last_error_code = KESSHO_PRODUCT_ERROR_INVALID_SEQUENCER_LANE;
    return;
  }
  LaneState& lane = synth_lanes[event.index];
  ProductArpRuntimeState& arp = lane.arp;
  const ProductArpPatternState& pending_arp = lane.pending_arp;
  const bool was_enabled = arp.enabled;
  arp.enabled = pending_arp.enabled;
  arp.length = pending_arp.length;
  arp.rate = pending_arp.rate;
  arp.active_mask = pending_arp.active_mask;
  arp.reset_mask = pending_arp.reset_mask;
  arp.flow = pending_arp.flow;
  arp.contour_mode = pending_arp.contour_mode;
  arp.boundary_mode = pending_arp.boundary_mode;
  arp.fixed_midi_mode = pending_arp.fixed_midi_mode;
  for (uint32_t step = 0u; step < kMaxProductArpSteps; ++step) {
    arp.midi_notes[step] = pending_arp.midi_notes[step];
    arp.contour[step] = pending_arp.contour[step];
    arp.dice_indices[step] = hashU32(
        arp.active_mask * 0x9e3779b1u +
        arp.reset_mask * 0x632be59bu +
        event.index * 0x85ebca6bu +
        step * 0xc2b2ae35u);
  }
  if (!arp.enabled) {
    arp.cursor = 0u;
    arp.current_step = 0u;
    arp.current_midi = -1.0f;
    arp.next_event_sample = 0u;
    arp.runtime_initialized = false;
    arp.random_counter = 0u;
  } else if (!was_enabled) {
    arp.cursor = 0u;
    arp.current_step = 0u;
    arp.current_midi = -1.0f;
    arp.next_event_sample = 0u;
    arp.runtime_initialized = false;
    arp.random_counter = 0u;
  } else if (arp.cursor >= arp.length) {
    arp.cursor %= arp.length;
  }
  telemetry.last_error_code = KESSHO_PRODUCT_OK;
}
