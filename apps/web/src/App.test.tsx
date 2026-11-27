import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it('muestra las bases y el estado de la API', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));

    render(<App />);

    expect(screen.getByText('Bases: Norte, Lima, Sur')).toBeDefined();
    expect(await screen.findByText('disponible')).toBeDefined();
  });

  it('avisa cuando la API no responde', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('sin red')));

    render(<App />);

    expect(await screen.findByText('sin conexión')).toBeDefined();
  });
});
