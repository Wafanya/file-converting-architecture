import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Request } from 'express';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthUser } from './auth.types';

export interface AuthTokenPayload {
  sub: string;
  email: string;
}

function extractJwtFromRequest(req: Request): string | null {
  const header = ExtractJwt.fromAuthHeaderAsBearerToken()(req);
  if (header) return header;
  const queryToken = req.query?.access_token;
  return typeof queryToken === 'string' && queryToken.trim()
    ? queryToken.trim()
    : null;
}

/** Validates JWT signature locally (shared JWT_SECRET with auth-service). */
@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({
      jwtFromRequest: extractJwtFromRequest,
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_SECRET ?? 'dev-jwt-secret-change-me',
    });
  }

  validate(payload: AuthTokenPayload): AuthUser {
    return { userId: payload.sub, email: payload.email };
  }
}
