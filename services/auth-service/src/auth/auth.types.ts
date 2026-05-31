export interface AuthUser {
  userId: string;
  email: string;
}

export interface AuthTokenPayload {
  sub: string;
  email: string;
}
