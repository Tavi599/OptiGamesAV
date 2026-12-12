// Public settings (not secrets). PROXY_URL is the address of the Cloudflare
// Worker from worker/ (the Steam key lives only there). Empty = no Steam sync.
export const PROXY_URL = 'https://optigames-proxy.optigames-vault.workers.dev';
// Steam sync: on app start, then every SYNC_EVERY while the app is open.
export const SYNC_EVERY = 15 * 60 * 1000;
// Google sign-in (OAuth client id from Google Cloud; public, not a secret).
// Empty = the "Google account" block says sign-in is not set up yet.
export const GOOGLE_CLIENT_ID = '773994040235-ec73bhoaiij2v1lfalcdegj51drqi2sb.apps.googleusercontent.com';
// Drive sync: after an edit (debounced) and every DRIVE_EVERY while open.
export const DRIVE_EVERY = 5 * 60 * 1000;
