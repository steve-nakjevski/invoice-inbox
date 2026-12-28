export interface SignedInUser {
  email: string;
}

export type SignInResult = 'ok' | 'wrong' | 'tooMany' | 'error';
