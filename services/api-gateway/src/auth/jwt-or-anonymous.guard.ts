import {
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AuthUser } from './auth.types';

/** JWT required when AUTH_REQUIRED=true; otherwise allows anonymous user. */
@Injectable()
export class JwtOrAnonymousGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      query?: { access_token?: string };
      user?: AuthUser;
    }>();
    const authRequired = process.env.AUTH_REQUIRED !== 'false';
    const hasToken =
      !!request.headers.authorization ||
      (typeof request.query?.access_token === 'string' &&
        request.query.access_token.trim().length > 0);

    if (!hasToken && !authRequired) {
      request.user = { userId: 'anonymous', email: null, anonymous: true };
      return true;
    }

    return super.canActivate(context);
  }

  handleRequest<TUser = AuthUser>(
    err: Error | null,
    user: TUser | false,
    _info: unknown,
    context: ExecutionContext,
  ): TUser {
    const request = context.switchToHttp().getRequest<{
      headers: { authorization?: string };
      query?: { access_token?: string };
      user?: AuthUser;
    }>();
    const authRequired = process.env.AUTH_REQUIRED !== 'false';
    const hasToken =
      !!request.headers.authorization ||
      (typeof request.query?.access_token === 'string' &&
        request.query.access_token.trim().length > 0);

    if (!hasToken && !authRequired) {
      return request.user as TUser;
    }

    if (err || !user) {
      throw err ?? new UnauthorizedException('Authentication required');
    }

    return user;
  }
}
