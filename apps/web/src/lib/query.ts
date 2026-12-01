import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export function crearQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Los errores 4xx no mejoran reintentando; los de red o 5xx, una vez.
        retry: (intentos, error) =>
          intentos < 1 &&
          !(error instanceof ApiError && error.statusCode >= 400 && error.statusCode < 500),
      },
    },
  });
}
