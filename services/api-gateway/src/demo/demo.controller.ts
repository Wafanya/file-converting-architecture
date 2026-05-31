import { Controller, Get, Redirect } from '@nestjs/common';

@Controller('demo')
export class DemoController {
  @Get()
  @Redirect('/demo/index.html', 302)
  redirectToDemo() {
    return;
  }

  @Get('services-health')
  async getServicesHealth() {
    const services = [
      {
        id: 'api-gateway',
        name: 'API Gateway',
        port: 3000,
        url: 'http://localhost:3000/health',
      },
      {
        id: 'auth-service',
        name: 'Auth Service',
        port: 3003,
        url:
          process.env.AUTH_SERVICE_URL ??
          'http://auth-service:3003/health',
      },
      {
        id: 'conversion-service',
        name: 'Conversion Service',
        port: 3001,
        url:
          process.env.CONVERSION_SERVICE_URL ??
          'http://conversion-service:3001/health',
      },
      {
        id: 'notification-service',
        name: 'Notification Service',
        port: 3002,
        url:
          process.env.NOTIFICATION_SERVICE_URL ??
          'http://notification-service:3002/health',
      },
    ];

    const results = await Promise.all(
      services.map(async (service) => {
        try {
          const response = await fetch(service.url, {
            signal: AbortSignal.timeout(3000),
          });
          const body = (await response.json()) as { status?: string; service?: string };
          return {
            ...service,
            status: response.ok ? 'ok' : 'error',
            body,
          };
        } catch {
          return {
            ...service,
            status: 'error' as const,
            body: null,
          };
        }
      }),
    );

    return { checkedAt: new Date().toISOString(), services: results };
  }
}
