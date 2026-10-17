// Minimal service worker: it exists so the site can be installed and receive shared
// links. It caches nothing; every request goes to the network as usual.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
