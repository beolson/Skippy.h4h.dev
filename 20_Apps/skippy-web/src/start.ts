import { createCsrfMiddleware, createMiddleware, createStart } from "@tanstack/react-start";
import { requireSignIn } from "./server/middleware";

/**
 * Rejects server-function calls that come from another site. TanStack Start applies this by
 * default only while there is no `start.ts`; with one, it must be listed here.
 */
const csrf = createCsrfMiddleware({ filter: (ctx) => ctx.handlerType === "serverFn" });

/**
 * The Content Security Policy. Scripts and styles may be inline because the server-rendered page
 * carries TanStack's hydration scripts and React's `style` attributes; everything else is limited
 * to this origin. In development, Vite's hot reload also needs its WebSocket.
 */
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  import.meta.env.DEV ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const headers: Record<string, string> = {
  "Content-Security-Policy": contentSecurityPolicy,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

/** Adds the security headers to every response the app renders or returns. */
const securityHeaders = createMiddleware().server(async ({ next }) => {
  const result = await next();
  for (const [name, value] of Object.entries(headers)) result.response.headers.set(name, value);
  return result;
});

export const startInstance = createStart(() => ({
  requestMiddleware: [csrf, securityHeaders],
  // Every server function needs a signed-in member, unless it is listed as public.
  functionMiddleware: [requireSignIn],
}));

// Types the global middleware's context (`context.viewer`) in every server function. The route
// tree the Vite plugin writes declares the same; the one `tsr generate` writes for `just check`
// doesn't.
declare module "@tanstack/react-start" {
  interface Register {
    config: Awaited<ReturnType<typeof startInstance.getOptions>>;
  }
}
