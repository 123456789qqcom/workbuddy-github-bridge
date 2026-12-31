function FindProxyForURL(url, host) {
  host = host.toLowerCase();
  if (host == "github.com" || host.endsWith(".github.com") ||
      host.endsWith(".githubusercontent.com") || host.endsWith(".githubassets.com")) {
    return "PROXY 127.0.0.1:17890";
  }
  return "DIRECT";
}
