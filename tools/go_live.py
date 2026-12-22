#!/usr/bin/env python3
"""Put the site on its own domain, verify it with Google Search Console and switch on Google AdSense.

    python3 tools/go_live.py --google-verify CODE                  # prove to Google Search Console that the site is yours
    python3 tools/go_live.py --domain example.com                  # move to the domain
    python3 tools/go_live.py --adsense ca-pub-1234567890123456     # switch ads on (and everything from TMDB off)
    python3 tools/go_live.py --slot default=1234567890             # an ad unit for the ad spaces
    python3 tools/go_live.py --adsense off                         # no ads again (and TMDB posters back)

--google-verify  puts Google's <meta name="google-site-verification"> tag on the home page, where Search Console looks
           for it. Paste the code or the whole tag Google shows under "HTML tag".
--domain   writes the CNAME file GitHub Pages reads, and replaces the current address (taken from the
           Sitemap line of robots.txt) in canonical links, Open Graph tags, the sitemap, robots.txt and the
           page builders in tools/, so a rebuild keeps the new address.
--adsense  sets the publisher ID in docs/config.js, writes ads.txt and the <meta name="google-adsense-account"> tag
           AdSense checks for, and brings every page in line (tools/site_mode.py): with ads on, nothing on the site
           may come from TMDB, so posters become free pictures and posters drawn by Movi.
--slot     sets an ad unit ID (AdSense > Ads > By ad unit > Display ads). The spaces on the list pages all use the
           name "default". With no unit ID they stay hidden and Auto ads (switched on in AdSense) place the ads.

Every step can be run again: it replaces what an earlier run wrote. Commit and push afterwards.
"""
import argparse
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import site_mode  # noqa: E402

# --- per-site settings -------------------------------------------------------------------------------
SITE_DIR = 'docs'                   # folder GitHub Pages publishes, relative to the repo root
CONFIG_JS = 'config.js'             # file (inside SITE_DIR) with the line `adsense: { client: "", slots: {} },`
ABS_PATH_FILES = []                 # pages (inside SITE_DIR) with root-relative links like /name/...
# -------------------------------------------------------------------------------------------------------

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(REPO, SITE_DIR)
TEXT = ('.html', '.xml', '.txt', '.js', '.mjs', '.cjs', '.py', '.json', '.webmanifest')
SKIP_DIRS = {'.git', 'node_modules', 'vendor', 'cache', 'data', 'fonts', 'assets', 'img'}


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def write(p, text):
    with open(p, 'w', encoding='utf-8') as f:
        f.write(text)
    print('updated', os.path.relpath(p, REPO))


def current_url():
    m = re.search(r'^Sitemap:\s*(https://\S+?/)[^/\s]*sitemap\.xml\s*$', read(os.path.join(SITE, 'robots.txt')), re.M)
    if not m:
        sys.exit('robots.txt has no Sitemap line, so the current address is unknown')
    return m.group(1)


def text_files():
    for base in {SITE, os.path.join(REPO, 'tools')}:
        for d, dirs, files in os.walk(base):
            dirs[:] = [x for x in dirs if x not in SKIP_DIRS]
            for name in files:
                if name.endswith(TEXT) and name != 'go_live.py':
                    yield os.path.join(d, name)


def set_domain(domain):
    domain = domain.strip().lower().removeprefix('https://').removeprefix('http://').strip('/')
    if not re.fullmatch(r'(?:[a-z0-9-]+\.)+[a-z]{2,}', domain):
        sys.exit(f'not a domain name: {domain}')
    old, new = current_url(), f'https://{domain}/'
    write(os.path.join(SITE, 'CNAME'), domain + '\n')
    if old == new:
        print('address already', new)
        return
    old_path = re.sub(r'^https://[^/]+', '', old)           # e.g. /movi/
    for p in text_files():
        text = read(p)
        out = text.replace(old, new)
        if p.endswith('.html'):   # the address written out as text, e.g. "at ngcoding10.github.io/name"
            out = re.sub(r'(?<![/\w.-])' + re.escape(old[8:-1]) + r'(?![\w-])', domain, out)
        if os.path.relpath(p, SITE) in ABS_PATH_FILES and old_path != '/':
            out = re.sub(r'(["\'(=])' + re.escape(old_path), r'\1/', out)
        if out != text:
            write(p, out)
    print(f'address moved from {old} to {new}')


ADS_LINE = re.compile(r'adsense: \{ client: "([^"]*)", slots: \{([^}]*)\} \}')


def config():
    """(text of config.js, publisher ID, {space: unit})"""
    text = read(os.path.join(SITE, CONFIG_JS))
    m = ADS_LINE.search(text)
    if not m:
        sys.exit(f'{CONFIG_JS} has no line like: adsense: {{ client: "", slots: {{}} }},')
    return text, m[1], dict(re.findall(r'"([\w-]+)": "(\d+)"', m[2]))


def set_config(client=None, slots=None):
    text, old_client, old_slots = config()
    client = old_client if client is None else client
    units = ', '.join(f'"{k}": "{v}"' for k, v in (old_slots if slots is None else slots).items())
    line = f'adsense: {{ client: "{client}", slots: {{{" " + units + " " if units else ""}}} }}'
    out = ADS_LINE.sub(lambda m: line, text)
    if out != text:
        write(os.path.join(SITE, CONFIG_JS), out)


def set_meta(name, content):
    """Put <meta name content> on the home page, or take it away when content is empty."""
    home = os.path.join(SITE, 'index.html')
    text = read(home)
    out = re.sub(rf'[ \t]*<meta name="{name}" content="[^"]*">\n', '', text)
    if content:
        out, n = re.subn(r'(\n(\s*)<meta name="viewport"[^>]*>\n)', lambda m: f'{m[1]}{m[2]}<meta name="{name}" content="{content}">\n', out, count=1)
        if not n:
            sys.exit(f'could not find the viewport tag in index.html to put the {name} tag after')
    if out != text:
        write(home, out)


def set_verification(code):
    m = re.search(r'content=["\']([^"\']+)["\']', code)
    code = (m[1] if m else code).strip().removeprefix('google-site-verification=')
    if not re.fullmatch(r'[\w-]{20,100}', code, re.ASCII):
        sys.exit(f'that does not look like a Search Console code (about 43 letters, digits, - and _): {code}')
    set_meta('google-site-verification', code)


def set_adsense(pub):
    if pub == 'off':
        set_config(client='')
        set_meta('google-adsense-account', '')
        if os.path.exists(os.path.join(SITE, 'ads.txt')):
            os.remove(os.path.join(SITE, 'ads.txt'))
            print('removed', os.path.join(SITE_DIR, 'ads.txt'))
    else:
        if not re.fullmatch(r'ca-pub-\d{10,20}', pub):
            sys.exit(f'publisher ID should look like ca-pub-1234567890123456, not {pub}')
        set_config(client=pub)
        set_meta('google-adsense-account', pub)
        write(os.path.join(SITE, 'ads.txt'), f'google.com, {pub[3:]}, DIRECT, f08c47fec0942fa0\n')
    site_mode.apply()


def set_slots(pairs):
    slots = config()[2]
    for pair in pairs:
        name, _, unit = pair.partition('=')
        if not re.fullmatch(r'[\w-]+', name) or not re.fullmatch(r'\d{6,}', unit):
            sys.exit(f'--slot wants NAME=ADUNITID, for example default=1234567890, not {pair}')
        slots[name] = unit
    set_config(slots=slots)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--google-verify', metavar='CODE')
    ap.add_argument('--domain')
    ap.add_argument('--adsense')
    ap.add_argument('--slot', action='append', default=[])
    a = ap.parse_args()
    if not (a.google_verify or a.domain or a.adsense or a.slot):
        ap.print_help()
        return 2
    if a.google_verify:
        set_verification(a.google_verify)
    if a.domain:
        set_domain(a.domain)
    if a.adsense:
        set_adsense(a.adsense)
    if a.slot:
        set_slots(a.slot)
    return 0


if __name__ == '__main__':
    sys.exit(main())
