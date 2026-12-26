"""Sends harmless unsigned posts over ONE open connection, as Telegram does, with quiet gaps between them."""
import http.client, sys, time
host, gaps = sys.argv[1], [0, *map(float, sys.argv[2:])]
c = http.client.HTTPSConnection(host, timeout=25)
for g in gaps:
    time.sleep(g); t = time.time()
    new = c.sock is None
    try:
        c.request("POST", "/telegram", "{}"); r = c.getresponse(); r.read(); out = r.status
    except Exception as e:
        out = repr(e); c.close()
    print(f"after {g:g}s quiet: {out} in {time.time()-t:.2f}s ({'new' if new else 'same'} connection)", flush=True)
