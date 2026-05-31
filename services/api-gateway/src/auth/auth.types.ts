export interface AuthUser {
  userId: string;
  email: string | null;
  anonymous?: boolean;
}
