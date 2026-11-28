import { Engine } from "@babylonjs/core/Engines/engine";

export function createEngine(canvas: HTMLCanvasElement): Engine {
  const engine = new Engine(canvas, true, {
    preserveDrawingBuffer: true,
    stencil: true,
    adaptToDeviceRatio: true,
  });
  window.addEventListener("resize", () => {
    engine.resize();
  });
  return engine;
}
