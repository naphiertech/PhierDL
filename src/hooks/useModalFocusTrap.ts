import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  'a[href]:not([tabindex="-1"])',
  'button:not([disabled]):not([tabindex="-1"])',
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"])',
  'select:not([disabled]):not([tabindex="-1"])',
  'textarea:not([disabled]):not([tabindex="-1"])',
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

function isTabbable(el: HTMLElement): boolean {
  if (el.hidden || el.getAttribute("aria-hidden") === "true") {
    return false;
  }
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }
  return true;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
  ).filter(isTabbable);
}

/**
 * Traps Tab / Shift+Tab focus within a modal dialog and restores focus
 * to the element that held focus before the modal mounted. Safe under React StrictMode.
 */
export function useModalFocusTrap(containerRef: RefObject<HTMLElement | null>) {
  // Snapshot prior focus before commit so child `autoFocus` attributes do not overwrite it.
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const capturedRef = useRef(false);
  if (!capturedRef.current && typeof document !== "undefined") {
    capturedRef.current = true;
    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  }

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!container.contains(document.activeElement)) {
      const focusables = getFocusableElements(container);
      focusables[0]?.focus();
    }
  }, [containerRef]);

  useEffect(() => {
    const container = containerRef.current;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab") return;
      const node = containerRef.current;
      if (!node) return;

      const focusables = getFocusableElements(node);
      if (focusables.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!first || !last) return;

      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !node.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !node.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const target = previouslyFocusedRef.current;
      // Only restore focus on real unmount (under StrictMode simulated cleanup, `container` stays connected).
      if (container && !container.isConnected && target && target.isConnected) {
        target.focus();
      }
    };
  }, [containerRef]);
}
