// TensorFlow.js 3.x probes `window` even inside workers; alias it before tfjs loads.
const g = self as unknown as Record<string, unknown>;
if (typeof g.window === 'undefined') g.window = self;
export {};
