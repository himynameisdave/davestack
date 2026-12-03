// Global setup seeds these into every fresh test DB. Specs that need stable, known accounts (the
// screenshots project, so emails and counts look the same on every run) sign in as them.
export const SEED_PASSWORD = 'password123';

export const SEED_USERS = [
  { id: 'e2e-seed-admin', email: 'admin@example.test', name: 'Seed Admin', isAdmin: true },
  { id: 'e2e-seed-user', email: 'user@example.test', name: 'Seed User', isAdmin: false },
] as const;
