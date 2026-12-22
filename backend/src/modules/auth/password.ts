import { hash, verify } from '@node-rs/argon2';

// argon2id is the default algorithm in @node-rs/argon2.
export const hashPassword = (plain: string): Promise<string> => hash(plain);

export async function verifyPassword(storedHash: string, plain: string): Promise<boolean> {
  try {
    return await verify(storedHash, plain);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;
/** Verify against a throwaway hash so unknown-email logins cost the same as real ones. */
export async function burnPasswordCheck(plain: string): Promise<void> {
  dummy ??= hashPassword('yatra-dummy-password');
  await verifyPassword(await dummy, plain);
}
