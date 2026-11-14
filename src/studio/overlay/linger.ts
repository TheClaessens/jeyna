// The toast a save leaves, in the studio and in the Live window (D42). Its action takes the focus, so the keyboard
// reaches it without racing a timer; it stays while the pointer is on it or the focus is in it, and goes `ms` after
// both leave. Esc or the dismiss puts the focus back where it was. `key` is the toast shown (null: none); call this
// after the effect that shows `box`, so the focus lands on a shown button.
import { type FocusEvent, type KeyboardEvent, type RefObject, useEffect, useRef, useState } from "react";

export function useLinger(box: RefObject<HTMLElement | null>, ms: number, onDone: () => void, key: unknown, focus = true) {
  const back = useRef<HTMLElement | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const [hover, setHover] = useState(false);
  const [inside, setInside] = useState(false);
  // In a shadow root the document's active element is the host: the root knows the real one.
  const active = () => (box.current?.getRootNode() as Document | ShadowRoot | undefined)?.activeElement as HTMLElement | null | undefined;
  useEffect(() => {
    setHover(false); // a toast removed under the pointer never got its pointerleave
    setInside(false);
    if (key == null || !focus) return;
    back.current = active() ?? null;
    box.current?.querySelector("button")?.focus();
  }, [key]);
  useEffect(() => {
    if (key == null || hover || inside) return;
    const t = setTimeout(() => done.current(), ms);
    return () => clearTimeout(t);
  }, [hover, inside, key, ms]);
  const dismiss = () => {
    const a = active();
    if (a && box.current?.contains(a)) back.current?.focus();
    done.current();
  };
  return {
    dismiss,
    props: {
      onPointerEnter: () => setHover(true),
      onPointerLeave: () => setHover(false),
      onFocus: () => setInside(true),
      onBlur: (e: FocusEvent<HTMLElement>) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setInside(false),
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (e.key !== "Escape") return;
        e.stopPropagation(); // the finding page behind would take Esc as "back to the run"
        dismiss();
      },
    },
  };
}
