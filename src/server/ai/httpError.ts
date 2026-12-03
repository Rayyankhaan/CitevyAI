import { NextResponse } from 'next/server';
import { AiProviderError } from './types';

export function aiErrorToResponse(err: unknown) {
  if (err instanceof AiProviderError) {
    return NextResponse.json(
      {
        error: err.message,
        code: err.code,
        provider: err.provider,
        retryable: err.retryable,
      },
      { status: err.statusCode }
    );
  }

  return NextResponse.json(
    {
      error: err instanceof Error ? err.message : 'Unexpected server error while running AI operation.',
      code: 'UPSTREAM_ERROR',
    },
    { status: 500 }
  );
}
