// Public settings (not secrets). PROXY_URL is the address of the Cloudflare
// Worker from worker/ (the Steam key lives only there). Empty = no Steam sync.
export const PROXY_URL = 'https://optigames-proxy.optigames-vault.workers.dev';
// Steam sync: on app start, then every SYNC_EVERY while the app is open.
export const SYNC_EVERY = 15 * 60 * 1000;
