import { NextResponse } from 'next/server';
import { getEnvDiagnostics } from '@/src/lib/env';

export const dynamic = 'force-dynamic';

export async function GET() {
  const diagnostics = getEnvDiagnostics();
  return NextResponse.json(
    {
      status: 'ok',
      service: 'citevy-ai',
      phase: 'phase-1-foundation',
      timestamp: new Date().toISOString(),
      environment: diagnostics,
    },
    { status: 200 }
  );
}
