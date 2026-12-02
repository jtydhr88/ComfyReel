export interface Rect { x: number; y: number; width: number; height: number }

export function frameNdc(clientX: number, clientY: number, box: { left: number; top: number; width: number; height: number }, frame: Rect): { x: number; y: number } {
  return { x: ((clientX - box.left - frame.x) / frame.width) * 2 - 1, y: -((clientY - box.top - frame.y) / frame.height) * 2 + 1 }
}
