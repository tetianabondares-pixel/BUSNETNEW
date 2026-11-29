import { useEffect, useRef } from "react";

export type TouchGestureOptions = {
  onSwipeLeft?: () => void;
  onSwipeRight?: () => void;
  onSwipeDown?: () => void;
  onSwipeUp?: () => void;
  onDoubleTap?: () => void;
  threshold?: number;
  edgeThreshold?: number;
  requireEdgeForRight?: boolean;
  swipeDownStartHeight?: number;
  disabled?: boolean;
};

export function useTouchGestures<T extends HTMLElement = HTMLElement>(
  options: TouchGestureOptions,
) {
  const ref = useRef<T>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const triggerHaptic = () => {
      try {
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate(12);
        }
      } catch {
        // Ignore haptics errors if blocked by browser policy
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (optionsRef.current.disabled) return;
      if (e.touches.length !== 1) return;

      const touch = e.touches[0];
      const now = Date.now();

      // Check double tap
      if (optionsRef.current.onDoubleTap) {
        if (now - lastTapRef.current < 280) {
          optionsRef.current.onDoubleTap();
          triggerHaptic();
          lastTapRef.current = 0;
          return;
        }
        lastTapRef.current = now;
      }

      touchStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        time: now,
      };
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (!touchStartRef.current) return;
      const touch = e.changedTouches[0];
      const deltaX = touch.clientX - touchStartRef.current.x;
      const deltaY = touch.clientY - touchStartRef.current.y;
      const deltaTime = Date.now() - touchStartRef.current.time;
      const startX = touchStartRef.current.x;
      const startY = touchStartRef.current.y;
      touchStartRef.current = null;

      const threshold = optionsRef.current.threshold ?? 45;
      const edgeThreshold = optionsRef.current.edgeThreshold ?? 50;

      // Ensure gesture wasn't a very slow drag (> 600ms)
      if (deltaTime > 600) return;

      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaY);

      // Horizontal swipe
      if (absX > threshold && absX > absY * 1.4) {
        if (deltaX > 0 && optionsRef.current.onSwipeRight) {
          // If edge restriction applies
          if (!optionsRef.current.requireEdgeForRight || startX <= edgeThreshold) {
            optionsRef.current.onSwipeRight();
            triggerHaptic();
          }
        } else if (deltaX < 0 && optionsRef.current.onSwipeLeft) {
          optionsRef.current.onSwipeLeft();
          triggerHaptic();
        }
        return;
      }

      // Vertical swipe down (e.g. for closing bottom sheet / modal)
      if (absY > threshold && absY > absX * 1.4) {
        if (
          deltaY > 0 &&
          optionsRef.current.onSwipeDown &&
          (!optionsRef.current.swipeDownStartHeight ||
            startY <= el.getBoundingClientRect().top + optionsRef.current.swipeDownStartHeight)
        ) {
          optionsRef.current.onSwipeDown();
          triggerHaptic();
        } else if (deltaY < 0 && optionsRef.current.onSwipeUp) {
          optionsRef.current.onSwipeUp();
          triggerHaptic();
        }
      }
    };

    el.addEventListener("touchstart", handleTouchStart, { passive: true });
    el.addEventListener("touchend", handleTouchEnd, { passive: true });

    return () => {
      el.removeEventListener("touchstart", handleTouchStart);
      el.removeEventListener("touchend", handleTouchEnd);
    };
  }, []);

  return ref;
}
