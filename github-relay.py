"""Local GitHub relay for mainland China networks.

Bypasses polluted DNS by connecting github.com to verified IPs directly.
No admin rights, no third-party proxy, no token stored.

Usage:  python github-relay.py
Then:   git config --global http.proxy http://127.0.0.1:17890
        git config --global https.proxy http://127.0.0.1:17890
"""

import socket
import sys
import threading

PORT = 17890
# Verified reachable GitHub edge IPs (2026-12-31, China Telecom/Unicom)
IP_MAP = {
    "github.com": ["140.82.114.4", "20.205.243.166", "140.82.112.4"],
    "api.github.com": ["140.82.114.5", "140.82.112.6"],
    "codeload.github.com": ["140.82.114.9", "140.82.112.10"],
    "githubusercontent.com": ["185.199.108.133", "185.199.109.133"],
}


def resolve_host(host):
    host = host.lower().rstrip(".")
    for suffix, ips in IP_MAP.items():
        if host == suffix or host.endswith("." + suffix):
            return ips
    try:
        return [socket.gethostbyname(host)]
    except OSError:
        return []


def connect_upstream(host, port):
    last_err = None
    for ip in resolve_host(host):
        try:
            s = socket.create_connection((ip, port), timeout=8)
            return s
        except OSError as e:
            last_err = e
    raise last_err or OSError("no reachable IP for " + host)


def pipe(a, b):
    try:
        while True:
            data = a.recv(65536)
            if not data:
                break
            b.sendall(data)
    except OSError:
        pass
    finally:
        try:
            b.shutdown(socket.SHUT_WR)
        except OSError:
            pass


def handle(client):
    try:
        client.settimeout(15)
        req = b""
        while b"\r\n\r\n" not in req:
            chunk = client.recv(4096)
            if not chunk:
                return
            req += chunk
            if len(req) > 65536:
                return
        first = req.split(b"\r\n", 1)[0].decode("latin-1")
        parts = first.split()
        if len(parts) < 3:
            return
        method, target = parts[0], parts[1]
        if method.upper() == "CONNECT":
            host, _, port = target.rpartition(":")
            port = int(port)
            upstream = connect_upstream(host, port)
            client.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        else:
            # Plain HTTP proxy request: rebuild Host header target to fixed IP
            from urllib.parse import urlsplit
            u = urlsplit(target)
            host = u.hostname or ""
            port = u.port or 80
            upstream = connect_upstream(host, port)
            path = u.path or "/"
            if u.query:
                path += "?" + u.query
            headers = req.split(b"\r\n", 1)[1].replace(
                ("Host: " + host).encode("latin-1"),
                ("Host: " + host).encode("latin-1"),
            )
            upstream.sendall(
                ("%s %s HTTP/1.1\r\n" % (method.upper(), path)).encode("latin-1") + headers
            )
        client.settimeout(None)
        upstream.settimeout(None)
        t1 = threading.Thread(target=pipe, args=(client, upstream), daemon=True)
        t2 = threading.Thread(target=pipe, args=(upstream, client), daemon=True)
        t1.start()
        t2.start()
        t1.join()
        t2.join()
    except Exception as e:
        print("[relay] error:", e, flush=True)
    finally:
        try:
            client.close()
        except OSError:
            pass


def main():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind(("127.0.0.1", PORT))
    srv.listen(64)
    print("[relay] listening on http://127.0.0.1:%d" % PORT, flush=True)
    while True:
        client, _ = srv.accept()
        threading.Thread(target=handle, args=(client,), daemon=True).start()


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
