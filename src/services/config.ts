export interface ServiceConfig {
  apiBaseUrl: string;
  geminiProxyPath: string;
  cmsWebhookBase: string;
  defaultLocale: string;
  sampleDataLabel: string;
}

export const SERVICE_CONFIG: ServiceConfig = {
  apiBaseUrl: process.env.NEXT_PUBLIC_API_BASE_URL || '/api',
  geminiProxyPath: '/api/ai',
  cmsWebhookBase: '/api/cms',
  defaultLocale: 'en-IN',
  sampleDataLabel: 'Sample Data',
};
