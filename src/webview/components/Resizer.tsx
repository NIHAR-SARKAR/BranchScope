import * as React from 'react';

interface ResizerProps {
  className: string;
  axis: 'x' | 'y';
  /** Called with the distance dragged so far. */
  onStart: () => (distance: number) => void;
}

/** A handle that reports how far it is dragged. */
export const Resizer: React.FC<ResizerProps> = ({ className, axis, onStart }) => (
  <div
    className={className}
    role="separator"
    onPointerDown={(e) => {
      e.preventDefault();
      e.stopPropagation();
      const target = e.currentTarget;
      const position = (event: PointerEvent | React.PointerEvent) => (axis === 'x' ? event.clientX : event.clientY);
      const start = position(e);
      const onDrag = onStart();
      const move = (event: PointerEvent) => onDrag(position(event) - start);
      const stop = () => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('lostpointercapture', stop);
      };
      target.setPointerCapture(e.pointerId);
      target.addEventListener('pointermove', move);
      target.addEventListener('lostpointercapture', stop);
    }}
  />
);
