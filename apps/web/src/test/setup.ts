import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { limpiarSesion } from '@/lib/sesion';

// `findBy…` y `waitFor` esperan 1 s por defecto: poco cuando la máquina o el CI están cargados.
configure({ asyncUtilTimeout: 5_000 });

afterEach(() => {
  cleanup();
  limpiarSesion();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

// jsdom no trae estas API y Radix / sonner las usan.
class ObservadorVacio {
  observe() {}
  unobserve() {}
  disconnect() {}
}

window.ResizeObserver ??= ObservadorVacio as unknown as typeof ResizeObserver;
window.matchMedia ??= ((consulta: string) => ({
  matches: false,
  media: consulta,
  onchange: null,
  addEventListener() {},
  removeEventListener() {},
  addListener() {},
  removeListener() {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};
window.scrollTo = () => {};
