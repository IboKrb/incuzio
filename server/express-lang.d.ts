// req.lang – set for every request by langMiddleware (server/i18n.ts), registered early in server/index.ts.
import type { Lang } from '../shared/i18n-config.ts';

declare global {
  namespace Express {
    interface Request {
      /** Interface language of this request: X-Lang → ?lang= → Accept-Language → 'en' */
      lang: Lang;
    }
  }
}

export {};
