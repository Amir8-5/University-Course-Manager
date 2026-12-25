import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server'

// The home page shows the landing page or a guest's dashboard, and guests open course pages.
// Their data stays safe without the proxy: every Server Action and API route checks the user itself.
const isPublicRoute = createRouteMatcher([
  '/',
  '/course(.*)',
  '/library(.*)',
  '/api/library(.*)',
  '/sitemap.xml',
  '/robots.txt',
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/api/calendar/(.*)',
  '/api/webhooks(.*)',
])

const handler = clerkMiddleware(
  async (auth, request) => {
    if (!isPublicRoute(request)) {
      await auth.protect()
    }
  },
  { clockSkewInMs: 30_000 }
)

// Next.js 16+: file must be named proxy.ts and export a named "proxy" function
export const proxy = handler

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
}
