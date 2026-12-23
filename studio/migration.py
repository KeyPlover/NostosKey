"""Generate an optional Caddy include for a single operator-pinned V1 source."""
import argparse
import re


def routes(host):
    if not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+", host):
        raise ValueError("Expected a lowercase DNS hostname without port, path or scheme")
    origin = "https://" + host
    lines = ["handle /nk-source/* {", " route {", "  header Cache-Control no-store",
             '  respond /nk-source/info "' + origin + '" 200']
    for method, path in [("POST", "/identity/accounts/prelogin"),
                         ("POST", "/identity/connect/token"), ("GET", "/api/sync")]:
        lines += [
            "  handle /nk-source" + path + " {",
            "   @wrong" + path.split("/")[-1] + " not method " + method,
            "   respond @wrong" + path.split("/")[-1] + " 405",
            "   rewrite * " + path + "?",
            "   reverse_proxy " + origin + " {",
            "    header_up Host " + host,
            "    header_up -Cookie",
            "    header_up -Referer",
            "    header_down -Set-Cookie",
            "    header_down -Location",
            "    header_down Content-Type application/json",
            "    header_down X-Content-Type-Options nosniff",
            "    header_down Content-Security-Policy \"default-src 'none'; sandbox\"",
            "    header_down -Clear-Site-Data",
            "    header_down -Access-Control-Allow-Origin",
            "    header_down Cache-Control no-store",
            "   }", "  }",
        ]
    return "\n".join(lines + ["  respond 404", " }", "}"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host")
    print(routes(parser.parse_args().host))
