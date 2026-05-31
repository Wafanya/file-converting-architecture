import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthProxyController } from './auth-proxy.controller';
import { JwtOrAnonymousGuard } from './jwt-or-anonymous.guard';
import { JwtStrategy } from './jwt.strategy';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      secret: process.env.JWT_SECRET ?? 'dev-jwt-secret-change-me',
    }),
  ],
  controllers: [AuthProxyController],
  providers: [JwtStrategy, JwtOrAnonymousGuard],
  exports: [JwtOrAnonymousGuard],
})
export class AuthModule {}
