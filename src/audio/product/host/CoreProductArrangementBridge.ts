export class CoreProductArrangementBridge {
  private runtimeWalkStatePatch: Record<string, number> = {};
  private sliders: Record<string, unknown> | null = null;
  private adapter?: Record<string, unknown>;
  private restartState: Record<string, unknown> | null = null;
  private projected: Record<string, unknown> | null = null;

  createState(
    latestSliderState: Record<string, unknown> | null,
    adapterState: Record<string, unknown>,
  ): Record<string, unknown> | null {
    // Both inputs are immutable host snapshots. Visual ticks normally change
    // neither. A walk changes only the overlay, never the saved restart values.
    if (this.sliders !== latestSliderState || this.adapter !== adapterState) {
      this.sliders = latestSliderState;
      this.adapter = adapterState;
      this.restartState = latestSliderState || Object.keys(adapterState).length
        ? { ...latestSliderState, ...adapterState } : null;
      this.projected = null;
    }
    if (this.projected || !this.restartState) return this.projected;
    const state = {
      ...this.restartState,
      ...this.runtimeWalkStatePatch,
    };
    Object.defineProperty(state, '__arrangementRestartState', {
      value: this.restartState,
      enumerable: false,
      configurable: true,
    });
    this.projected = state;
    return state;
  }

  setRuntimeWalkStatePatch(patch: Record<string, number>): void {
    const keys = Object.keys(patch);
    if (keys.length === Object.keys(this.runtimeWalkStatePatch).length &&
        keys.every(key => patch[key] === this.runtimeWalkStatePatch[key])) return;
    this.runtimeWalkStatePatch = { ...patch };
    this.projected = null;
  }
}
