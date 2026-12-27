import { HEIGHT, WIDTH } from './renderCatalog.js';

export class BoardInput {
  constructor({ canvas, boardView, getSnapshot, onSelect }) {
    this.canvas = canvas;
    this.boardView = boardView;
    this.getSnapshot = getSnapshot;
    this.onSelect = onSelect;
    this.handlePointerDown = (event) => this.onPointerDown(event);
  }

  bind() {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
  }

  unbind() {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
  }

  pointerToLogical(event) {
    const bounds = this.canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return null;
    return {
      x: ((event.clientX - bounds.left) / bounds.width) * WIDTH,
      y: ((event.clientY - bounds.top) / bounds.height) * HEIGHT,
    };
  }

  onPointerDown(event) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const snapshot = this.getSnapshot();
    if (!snapshot || snapshot.phase !== 'playing') return;
    const point = this.pointerToLogical(event);
    if (!point) return;

    const hitIndex = this.boardView.hitTest(point.x, point.y, 0.56);
    if (hitIndex < 0) return;

    this.onSelect(hitIndex, 0.2);
  }
}
