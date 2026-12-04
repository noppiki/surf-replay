// One playhead store; every pane subscribes. Time is the source of truth, never index.
export function createStore(initial) {
  let state = initial;
  const subs = new Set();
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const f of subs) f(state);
    },
    subscribe(f) { subs.add(f); f(state); return () => subs.delete(f); },
  };
}

export const EVENT_COLORS = {
  paddle: "#1E9A90",
  takeoff: "#E9A800",
  ride: "#D63A78",
  wipeout: "#48504E",
};
export const EVENT_LABELS = {
  paddle: "パドル",
  takeoff: "テイクオフ",
  ride: "ライド",
  wipeout: "ワイプアウト",
};
