import type { CoreProductEvent } from '../../coreProductEvents';
import type { CoreProductRuntime } from '../../coreProductRuntime';

// Same finite capacity as the Product ABI. A caller-owned group is one control
// transaction, not a series of 24-event edits separated by arbitrary timers.
const RUNTIME_EVENT_BATCH_SIZE = 4096;

export class CoreProductRuntimeEventBatcher {
  private depth = 0;
  private readonly queue: CoreProductEvent[] = [];
  private readonly pendingGroups: CoreProductEvent[][] = [];
  private pendingEventCount = 0;

  constructor(private readonly runtime: CoreProductRuntime) {}

  post(event: CoreProductEvent): void {
    this.postMany([event]);
  }

  postMany(events: readonly CoreProductEvent[]): void {
    if (events.length === 0) return;
    if (events.length + (this.depth > 0 ? this.queue.length : 0) > RUNTIME_EVENT_BATCH_SIZE) {
      throw new RangeError('Product event group exceeds the native control queue capacity');
    }
    if (this.depth > 0) {
      this.queue.push(...events);
      return;
    }
    if (this.pendingGroups.length === 0 && this.runtime.renderRunning) {
      this.postManyNow(events);
      return;
    }
    if (this.pendingEventCount + events.length > RUNTIME_EVENT_BATCH_SIZE) {
      throw new RangeError('Product pending control event capacity is full');
    }
    this.pendingGroups.push([...events]);
    this.pendingEventCount += events.length;
    this.flushWhenRuntimeRunning();
  }

  private postManyNow(events: readonly CoreProductEvent[]): void {
    this.runtime.postEvents(events);
  }

  run<T>(operation: () => T): T {
    const queueStart = this.queue.length;
    this.depth += 1;
    try {
      return operation();
    } catch (error) {
      this.queue.length = queueStart;
      throw error;
    } finally {
      this.depth -= 1;
      if (this.depth === 0 && this.queue.length > 0) {
        this.postMany(this.queue.splice(0));
      }
    }
  }

  flushWhenRuntimeRunning(): void {
    if (!this.runtime.renderRunning) return;
    while (this.pendingGroups.length > 0) {
      const group = this.pendingGroups[0]!;
      this.postManyNow(group);
      this.pendingGroups.shift();
      this.pendingEventCount -= group.length;
    }
  }

  dispose(): void {
    this.queue.length = 0;
    this.pendingGroups.length = 0;
    this.pendingEventCount = 0;
  }
}
