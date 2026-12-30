// Guarda só o aplicativo (telas e ícones), para abrir rápido. Dado de cliente nunca passa por aqui.
const CAIXA = "luyi-app", ARQUIVOS = ["./", "app.css", "app.js", "chave.js", "app.webmanifest", "icone-180.png", "icone-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CAIXA).then(c => c.addAll(ARQUIVOS))); self.skipWaiting(); });
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url), nome = u.href.slice(self.registration.scope.length).split("?")[0] || "./";
  if (e.request.method !== "GET" || !u.href.startsWith(self.registration.scope) || !ARQUIVOS.includes(nome)) return;
  // Primeiro a rede (para receber atualização); sem rede, a cópia guardada. O endereço de volta do login não é guardado.
  e.respondWith(fetch(e.request).then(r => { if (r.ok && !u.search) { const c = r.clone(); e.waitUntil(caches.open(CAIXA).then(x => x.put(e.request, c))); } return r; })
    .catch(() => caches.match(nome === "./" ? self.registration.scope : e.request)));
});
