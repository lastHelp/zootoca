// Named events between a scene and its scenarios. Each Scene has its own
// bus and hands it to its scenarios (see ScenarioGame) - so scenarios talk
// to each other through it without knowing about one another or the scene.
export class EventBus {
  constructor() {
    this.handlers = new Map();
  }

  // Returns a function that unsubscribes again.
  on(event, handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event).add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    this.handlers.get(event)?.delete(handler);
  }

  // Calls every handler right away, in the order they subscribed. One that
  // throws is reported and the rest still run - a bug in one scenario
  // mustn't swallow the event for the others (the score screen at the
  // phase's end, say).
  emit(event, ...args) {
    // A copy: a handler may unsubscribe (or subscribe) while it runs.
    [...(this.handlers.get(event) ?? [])].forEach((handler) => {
      try {
        handler(...args);
      } catch (error) {
        console.error(`"${event}" handler failed:`, error);
      }
    });
  }

  clear() {
    this.handlers.clear();
  }
}
