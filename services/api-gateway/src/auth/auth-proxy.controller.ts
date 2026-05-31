import {
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  Post,
} from '@nestjs/common';
@Controller('auth')
export class AuthProxyController {
  private readonly authBase =
    process.env.AUTH_SERVICE_URL?.replace(/\/health$/, '') ??
    'http://auth-service:3003';

  @Post('register')
  register(@Body() body: unknown) {
    return this.proxy('POST', '/auth/register', body);
  }

  @Post('login')
  login(@Body() body: unknown) {
    return this.proxy('POST', '/auth/login', body);
  }

  @Get('me')
  me(@Headers('authorization') authorization?: string) {
    return this.proxy('GET', '/auth/me', undefined, authorization);
  }

  private async proxy(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    authorization?: string,
  ) {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (authorization) {
      headers.Authorization = authorization;
    }

    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const response = await fetch(`${this.authBase}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10000),
      });

      const text = await response.text();
      let data: unknown = {};
      if (text) {
        try {
          data = JSON.parse(text) as unknown;
        } catch {
          data = { message: text };
        }
      }

      if (!response.ok) {
        const payload =
          typeof data === 'object' && data !== null ? data : { message: text };
        throw new HttpException(payload, response.status);
      }

      return data;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException(
        { message: 'Auth service unavailable' },
        503,
      );
    }
  }
}
