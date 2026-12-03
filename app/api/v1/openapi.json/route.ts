import { NextResponse } from 'next/server';

export async function GET() {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'Citevy AI Public Commercial API',
      version: '1.0.0',
      description:
        'Versioned REST API for reading persisted Citevy AI technical SEO audits, recommendations, AI visibility telemetry, citations, content drafts, reports, and governed AutoPilot state. Requires Growth+ plan and scoped Bearer API key (cvy_live_...).',
    },
    servers: [{ url: '/api/v1' }],
    components: {
      securitySchemes: {
        BearerApiKey: {
          type: 'http',
          scheme: 'bearer',
          description: 'Scoped API key generated in Citevy AI Developer API dashboard (cvy_live_...)',
        },
      },
    },
    security: [{ BearerApiKey: [] }],
    paths: {
      '/audits': {
        get: { summary: 'List technical SEO crawl jobs & scores', tags: ['Audits'], parameters: [{ name: 'websiteId', in: 'query', schema: { type: 'string', format: 'uuid' } }], responses: { '200': { description: 'OK' }, '401': { description: 'Unauthorized' }, '429': { description: 'Rate or quota exceeded' } } },
      },
      '/recommendations': {
        get: { summary: 'List SEO/GEO/AEO recommendations', tags: ['Audits'], responses: { '200': { description: 'OK' } } },
      },
      '/visibility': {
        get: { summary: 'List sampled AI visibility runs', tags: ['Visibility'], responses: { '200': { description: 'OK' } } },
      },
      '/citations': {
        get: { summary: 'List extracted AI citation sources', tags: ['Citations'], responses: { '200': { description: 'OK' } } },
      },
      '/content': {
        get: { summary: 'List Content Studio drafts', tags: ['Content'], responses: { '200': { description: 'OK' } } },
      },
      '/reports': {
        get: { summary: 'List white-label report records', tags: ['Reports'], responses: { '200': { description: 'OK' } } },
      },
      '/autopilot/actions': {
        get: { summary: 'List governed AutoPilot actions (read-only)', tags: ['AutoPilot'], responses: { '200': { description: 'OK' } } },
      },
    },
  };

  return NextResponse.json(spec, { status: 200 });
}
