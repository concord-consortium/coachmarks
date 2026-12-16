import { useRef, useSyncExternalStore } from "react";

export interface Store<T> {
  getSnapshot(): T;
  subscribe(listener: () => void): () => void;
  setState(updater: (prev: T) => T): void;
}

export function createStore<T>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setState: (updater) => {
      state = updater(state);
      // Snapshot before notifying — a listener that subscribes/unsubscribes during
      // notification mutates the live Set, but iteration is over the clone.
      for (const l of [...listeners]) l();
    },
  };
}

/**
 * Subscribes to a slice of store state. The selector MUST return a stable reference
 * across calls when the underlying state is unchanged — return primitives or values
 * already stored on state. Returning a freshly-allocated object/array each call will
 * trigger React's "getSnapshot should be cached" warning and infinite re-renders.
 */
export function useStore<T, S>(store: Store<T>, selector: (state: T) => S): S {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.getSnapshot()),
    () => selector(store.getSnapshot()),
  );
}

/**
 * Like `useState`, but kept in a store read with `useSyncExternalStore`, so an update
 * renders at the same priority as an engine store update. Two updates made in the same
 * task, one to each, then reach the screen in the same frame. With `useState`, an update
 * made in an effect renders in a later task, and the browser can paint in between.
 */
export function useSyncState<T>(
  initial: T,
): [T, (update: T | ((prev: T) => T)) => void] {
  const storeRef = useRef<Store<T> | null>(null);
  if (!storeRef.current) storeRef.current = createStore(initial);
  const store = storeRef.current;
  const value = useStore(store, (s) => s);
  const setRef = useRef((update: T | ((prev: T) => T)) =>
    store.setState((prev) =>
      typeof update === "function" ? (update as (prev: T) => T)(prev) : update,
    ),
  );
  return [value, setRef.current];
}
