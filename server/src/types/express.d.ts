import type { UserDoc } from '../modules/users/model.js';

declare global {
  namespace Express {
    interface Request {
      auth?: {
        user: UserDoc;
        sessionId: string;
      };
    }
  }
}

export {};
