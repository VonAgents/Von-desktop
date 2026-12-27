import { flushSync } from "react-dom";

type ResizeCallback = (entries: readonly ResizeObserverEntry[]) => void;

interface Subscription {
  readonly callback: ResizeCallback;
  readonly flush: boolean;
  active: boolean;
}

interface Target {
  readonly subscriptions: Set<Subscription>;
  last: ResizeObserverEntry | null;
}

let observer: ResizeObserver | null = null;
const targets = new Map<Element, Target>();

function deliver(entries: readonly ResizeObserverEntry[]) {
  const batches = new Map<Subscription, ResizeObserverEntry[]>();
  for (const entry of entries) {
    const target = targets.get(entry.target);
    if (!target) continue;
    target.last = entry;
    for (const subscription of target.subscriptions) {
      const batch = batches.get(subscription);
      if (batch) batch.push(entry);
      else batches.set(subscription, [entry]);
    }
  }
  if (batches.size === 0) return;
  const run = () => {
    for (const [subscription, batch] of batches) {
      if (!subscription.active) continue;
      try {
        subscription.callback(batch);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  };
  let needsFlush = false;
  for (const subscription of batches.keys()) {
    if (subscription.flush) {
      needsFlush = true;
      break;
    }
  }
  if (needsFlush) flushSync(run);
  else run();
}

/** Flushes callbacks together before paint; pass `{ flush: false }` for DOM-only observers. */
export function observeResize(
  elements: Element | readonly Element[],
  callback: ResizeCallback,
  options?: { readonly flush?: boolean },
): () => void {
  if (typeof ResizeObserver === "undefined") return () => {};
  const shared = (observer ??= new ResizeObserver(deliver));
  const subscription: Subscription = { callback, flush: options?.flush !== false, active: true };
  const observed: readonly Element[] = Array.isArray(elements) ? elements : [elements as Element];
  for (const element of observed) {
    const target = targets.get(element);
    if (!target) {
      targets.set(element, { subscriptions: new Set([subscription]), last: null });
      shared.observe(element);
      continue;
    }
    target.subscriptions.add(subscription);
    const known = target.last;
    if (!known) continue;
    // Deliver the already-known size on a microtask instead of re-observing the node,
    // which would force a redundant layout notification for every existing subscriber.
    queueMicrotask(() => {
      if (!subscription.active) return;
      try {
        subscription.callback([known]);
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    });
  }
  return () => {
    if (!subscription.active) return;
    subscription.active = false;
    const unobserved = observed.filter((element) => {
      const target = targets.get(element);
      if (!target?.subscriptions.delete(subscription)) return false;
      return target.subscriptions.size === 0 && targets.delete(element);
    });
    if (targets.size > 0) {
      for (const element of unobserved) shared.unobserve(element);
    } else {
      observer?.disconnect();
      observer = null;
    }
  };
}
