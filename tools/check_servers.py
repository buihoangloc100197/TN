import urllib.request

for port in [3000, 4000]:
    try:
        url = f"http://127.0.0.1:{port}/"
        res = urllib.request.urlopen(url, timeout=3)
        print(f"Port {port}: UP (Status {res.status})")
    except Exception as e:
        print(f"Port {port}: DOWN ({e})")
