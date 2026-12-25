import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

interface ZoomablePhotoStageProps {
  src: string;
  alt: string;
  zoomed?: boolean;
  onZoomChange?: (zoomed: boolean) => void;
  onBackdropClick?: () => void;
  className?: string;
  imgClassName?: string;
}

interface FocalPoint {
  rx: number;
  ry: number;
}

interface PixelSize {
  width: number;
  height: number;
}

const DEFAULT_ZOOM_FACTOR = 2.5;
const MIN_ZOOM_FACTOR = 2.25;
const MAX_ZOOM_FACTOR = 3.25;
const DRAG_THRESHOLD_PX = 6;

export const ZoomablePhotoStage: React.FC<ZoomablePhotoStageProps> = ({
  src,
  alt,
  zoomed: controlledZoomed,
  onZoomChange,
  onBackdropClick,
  className = '',
  imgClassName = '',
}) => {
  const isControlled = controlledZoomed !== undefined;
  const [uncontrolledZoomed, setUncontrolledZoomed] = useState(false);
  const isZoomed = isControlled ? controlledZoomed : uncontrolledZoomed;

  const [zoomedSize, setZoomedSize] = useState<PixelSize | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const lastFittedSizeRef = useRef<PixelSize | null>(null);
  const pendingFocalRef = useRef<FocalPoint | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
    moved: boolean;
  } | null>(null);
  const suppressNextClickRef = useRef(false);

  const setZoomedState = useCallback(
    (next: boolean) => {
      if (!isControlled) {
        setUncontrolledZoomed(next);
      }
      onZoomChange?.(next);
    },
    [isControlled, onZoomChange],
  );

  // Reset cached zoom geometry whenever photo changes
  useEffect(() => {
    setZoomedSize(null);
    lastFittedSizeRef.current = null;
    pendingFocalRef.current = null;
    if (!isControlled) {
      setUncontrolledZoomed(false);
    }
  }, [src, isControlled]);

  const computeZoomSize = useCallback((fittedOverride?: PixelSize | null): PixelSize | null => {
    const img = imgRef.current;
    const stage = stageRef.current;
    let fitted = fittedOverride ?? lastFittedSizeRef.current;

    if (!fitted && img) {
      const rect = img.getBoundingClientRect();
      if (rect.width > 10 && rect.height > 10) {
        fitted = { width: rect.width, height: rect.height };
      } else if (stage && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const availW = Math.max(120, stage.clientWidth - 24);
        const availH = Math.max(120, stage.clientHeight - 24);
        const fitScale = Math.min(availW / img.naturalWidth, availH / img.naturalHeight, 1);
        fitted = {
          width: img.naturalWidth * fitScale,
          height: img.naturalHeight * fitScale,
        };
      }
    }

    if (!fitted || fitted.width <= 0 || fitted.height <= 0) return null;

    let factor = DEFAULT_ZOOM_FACTOR;
    if (img && img.naturalWidth > 0) {
      const naturalRatio = img.naturalWidth / fitted.width;
      if (naturalRatio > MIN_ZOOM_FACTOR) {
        factor = Math.min(MAX_ZOOM_FACTOR, Math.max(DEFAULT_ZOOM_FACTOR, naturalRatio));
      } else {
        factor = DEFAULT_ZOOM_FACTOR;
      }
    }

    return {
      width: Math.round(fitted.width * factor),
      height: Math.round(fitted.height * factor),
    };
  }, []);

  // Capture fitted image dimensions while unzoomed
  const captureFittedSize = useCallback(() => {
    if (isZoomed) return;
    const img = imgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (rect.width > 10 && rect.height > 10) {
      lastFittedSizeRef.current = { width: rect.width, height: rect.height };
    }
  }, [isZoomed]);

  // If zoomed state was toggled externally (e.g., top-bar "Zoom" button), ensure zoomedSize is computed
  useLayoutEffect(() => {
    if (!isZoomed) {
      setZoomedSize(null);
      pendingFocalRef.current = null;
      const stage = stageRef.current;
      if (stage) {
        stage.scrollLeft = 0;
        stage.scrollTop = 0;
      }
      return;
    }

    if (!zoomedSize) {
      const computed = computeZoomSize();
      if (computed) {
        setZoomedSize(computed);
      }
    }
  }, [isZoomed, zoomedSize, computeZoomSize]);

  // Scroll the zoomed photo directly to the tapped focal point before paint
  useLayoutEffect(() => {
    if (!isZoomed || !zoomedSize) return;
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage || !img) return;

    const focal = pendingFocalRef.current ?? { rx: 0.5, ry: 0.5 };
    pendingFocalRef.current = null;

    const applyScroll = () => {
      const s = stageRef.current;
      const imageEl = imgRef.current;
      if (!s || !imageEl) return;

      const stageRect = s.getBoundingClientRect();
      const imgRect = imageEl.getBoundingClientRect();
      if (imgRect.width <= 0 || imgRect.height <= 0) return;

      const imgOffsetLeft = imgRect.left - stageRect.left + s.scrollLeft;
      const imgOffsetTop = imgRect.top - stageRect.top + s.scrollTop;

      const targetLeft = imgOffsetLeft + focal.rx * imgRect.width - s.clientWidth / 2;
      const targetTop = imgOffsetTop + focal.ry * imgRect.height - s.clientHeight / 2;

      const maxLeft = Math.max(0, s.scrollWidth - s.clientWidth);
      const maxTop = Math.max(0, s.scrollHeight - s.clientHeight);

      s.scrollLeft = Math.min(maxLeft, Math.max(0, targetLeft));
      s.scrollTop = Math.min(maxTop, Math.max(0, targetTop));
    };

    applyScroll();
    const rafId = window.requestAnimationFrame(applyScroll);
    return () => window.cancelAnimationFrame(rafId);
  }, [isZoomed, zoomedSize]);

  const handleImageClick = (e: React.MouseEvent<HTMLImageElement>) => {
    e.stopPropagation();

    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    if (isZoomed) {
      setZoomedState(false);
      return;
    }

    const img = imgRef.current;
    if (img) {
      const rect = img.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const rx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        const ry = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
        const fitted = { width: rect.width, height: rect.height };
        lastFittedSizeRef.current = fitted;
        pendingFocalRef.current = { rx, ry };
        const nextSize = computeZoomSize(fitted);
        if (nextSize) {
          setZoomedSize(nextSize);
        }
      }
    }

    setZoomedState(true);
  };

  // Smooth desktop mouse-drag panning while zoomed
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isZoomed || e.pointerType !== 'mouse' || e.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startScrollLeft: stage.scrollLeft,
      startScrollTop: stage.scrollTop,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const stage = stageRef.current;
    if (!drag || !drag.active || !stage) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      drag.moved = true;
      setIsDragging(true);
      try {
        stage.setPointerCapture(drag.pointerId);
      } catch {
        // Ignore if capture is unavailable
      }
    }

    if (drag.moved) {
      stage.scrollLeft = drag.startScrollLeft - dx;
      stage.scrollTop = drag.startScrollTop - dy;
    }
  };

  const finishPointerDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const stage = stageRef.current;
    if (!drag) return;

    if (drag.moved) {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 80);
      try {
        if (stage?.hasPointerCapture(e.pointerId)) {
          stage.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }

    dragStateRef.current = null;
    setIsDragging(false);
  };

  return (
    <div
      ref={stageRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointerDrag}
      onPointerCancel={finishPointerDrag}
      onClick={(e) => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = false;
          return;
        }
        if (e.target === e.currentTarget) {
          onBackdropClick?.();
        }
      }}
      className={`${
        isZoomed
          ? 'flex min-h-0 flex-1 overflow-auto touch-pan-x touch-pan-y select-none'
          : 'flex min-h-0 flex-1 items-center justify-center overflow-hidden'
      } ${isZoomed && isDragging ? 'cursor-grabbing' : ''} ${className}`}
    >
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        draggable={false}
        onLoad={captureFittedSize}
        onClick={handleImageClick}
        style={
          isZoomed && zoomedSize
            ? {
                width: `${zoomedSize.width}px`,
                height: `${zoomedSize.height}px`,
              }
            : undefined
        }
        className={`${
          isZoomed
            ? `m-auto max-w-none shrink-0 rounded-xl object-contain shadow-2xl ${
                isDragging ? 'cursor-grabbing' : 'cursor-zoom-out'
              }`
            : 'max-h-full max-w-full h-auto w-auto cursor-zoom-in rounded-xl object-contain shadow-2xl'
        } ${imgClassName}`}
      />
    </div>
  );
};
