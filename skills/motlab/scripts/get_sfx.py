"""Find and download openly licensed sound effects and music into a project.

  python get_sfx.py search "whoosh" [--license cc0|commercial] [--min 0.2] [--max 5] [--n 20]
      Sound effects from Openverse (api.openverse.org; most are Freesound's high-quality MP3 previews): id, length,
      licence, creator and title, at most 20. --min and --max are seconds. cc0 (default) needs no credit; commercial
      also allows CC BY, which must be credited.

  python get_sfx.py search "calm piano" --music [--min 30] [--max 180] [--n 20]
      Music from Kevin MacLeod's catalogue (incompetech.com, CC BY 4.0: credit needed): id, length, BPM, title, genre,
      feel and instruments. Words are matched against all of those and the description, so moods and instruments work
      ("driving electronic", "relaxed guitar"). Tracks that match more of the words come first.

  python get_sfx.py search "lofi" --music --license cc0 [--min 30] [--max 600]
      CC0 music from Openverse, 30 s or longer, mostly Freesound loops and short pieces: no credit needed.

  python get_sfx.py get <id> [<id> ...] [--out audio/sfx]
      Downloads each sound or track and adds its credit line to CREDITS.md in the same folder.

  python get_sfx.py keep <file> [<file> ...] --out audio/sfx
  python get_sfx.py keep --matches scores.json --out audio/sfx
      Copies sounds downloaded into another folder (candidates to check with motlab sfx) into --out, with their
      credit lines from that folder's CREDITS.md. --matches takes the files that motlab sfx --json called a match.

Only CC0, public domain and CC BY come back. CC BY-SA and BY-ND are left out on purpose: under CC 4.0, sound synced to
a moving picture is an adapted work, so SA would put the whole video under the same licence and ND forbids it.
Without a key Openverse allows 20 requests a minute and 200 a day (its rate-limit headers, measured 2026-11-13).
A page is at most 20 results without a key (a larger page_size is a 401). Search is one request (up to 3 with --min or
--max; two with --music), and get is one or two per file. A licence is what the source states; check the page in
CREDITS.md before a paid use.
"""
import json, re, shutil, ssl, sys, urllib.error, urllib.parse, urllib.request
from pathlib import Path

API = 'https://api.openverse.org/v1/audio/'
INC = 'https://incompetech.com/music/royalty-free/'
UA = 'motlab-get-sfx'
LICENSES = {'cc0': 'cc0', 'commercial': 'cc0,pdm,by'}   # never by-sa, by-nd or nc (see above)
HEADER = '# Sound credits\n\nSounds and music from get_sfx.py. Keep this file with the project.\n\n'


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    try: return urllib.request.urlopen(req, timeout=60).read()
    except urllib.error.HTTPError as e: sys.exit(f'{url}: HTTP {e.code} {e.read().decode("utf-8", "replace")[:300]}')
    except urllib.error.URLError as e:
        # A Windows certificate store can hold an expired intermediate that breaks a valid chain (seen with
        # cdn.freesound.org on 2026-11-13 and incompetech.com on 2026-12-12). certifi's bundle verifies them.
        if not isinstance(e.reason, ssl.SSLCertVerificationError): raise
        try: import certifi
        except ImportError: sys.exit(f'{url}: {e.reason}. pip install certifi, then try again')
        return urllib.request.urlopen(req, timeout=60, context=ssl.create_default_context(cafile=certifi.where())).read()


def opt(args, name, default):
    if name in args:
        i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
    return default


def catalogue():
    genres = {str(g['id']): g['genre'] for g in json.loads(fetch(INC + 'genre.json'))}
    pieces = json.loads(fetch(INC + 'pieces.json'))
    for p in pieces: p['genre_name'] = genres.get(str(p.get('genre')), '')
    return pieces


def music_matches(pieces, words, lo=0, hi=0):
    """Tracks of lo to hi seconds that match any of the words, best first, newer first among equals. A word matches the
    start of a word in the title, genre, feel or instruments (counts 2), or in the description (counts 1)."""
    found = []
    for p in pieces:
        h, m, s = (int(v) for v in p['length'].split(':'))
        p['seconds'] = h * 3600 + m * 60 + s
        if p['seconds'] < lo or (hi and p['seconds'] > hi): continue
        tags = ' '.join(p.get(k) or '' for k in ('title', 'genre_name', 'feel', 'instruments'))
        about = p.get('description') or ''
        score = sum(2 if re.search(r'\b' + re.escape(w), tags, re.I) else 1 if re.search(r'\b' + re.escape(w), about, re.I) else 0
                    for w in words)
        if score: found.append((score, p.get('uploaded') or '', p['title'], p))
    return [p for *_, p in sorted(found, key=lambda x: x[:3], reverse=True)]


def search(args):
    music = '--music' in args
    if music: args.remove('--music')
    lic = opt(args, '--license', None)
    lo, hi, n = float(opt(args, '--min', '0')), float(opt(args, '--max', '0')), min(int(opt(args, '--n', '20')), 20)
    if lic not in (None, *LICENSES): sys.exit('--license is cc0 or commercial')
    if not args: sys.exit('search needs words, e.g. search "soft whoosh"')
    if music and lic != 'cc0':
        rows = music_matches(catalogue(), ' '.join(args).split(), lo, hi)
        if not rows: print('no matches'); return
        for p in rows[:n]:
            print(f"inc:{p['isrc']}  {p['seconds'] // 60}:{p['seconds'] % 60:02d}  {p.get('bpm') or '?':>3} bpm  "
                  f"{p['title'][:40]} | {p['genre_name']} | {(p.get('feel') or '')[:50]} | {(p.get('instruments') or '')[:60]}")
        print(f"{min(len(rows), n)} of {len(rows)} matches, CC BY 4.0 (credit needed). Get with: python get_sfx.py get <id> ... --out audio/music")
        return
    # Without a key Openverse answers a page_size above 20 with a 401, so --min and --max read up to 3 pages of 20.
    q = {'q': ' '.join(args)[:200], 'page_size': 20 if lo or hi else n, 'license': LICENSES[lic or 'cc0']}
    if music: q['length'] = 'short,medium'   # Openverse's buckets from 30 s to 10 min
    rows = []
    for page in range(1, 4 if lo or hi else 2):
        d = json.loads(fetch(API + '?' + urllib.parse.urlencode({**q, 'page': page})))
        rows += [r for r in d['results'] if lo * 1000 <= (r.get('duration') or 0) and (not hi or (r.get('duration') or 0) <= hi * 1000)]
        if len(rows) >= n or page >= d.get('page_count', 1): break
    rows = rows[:n]
    if not rows: print('no matches'); return
    for r in rows:
        credit = '' if r['license'] in ('cc0', 'pdm') else '  (credit needed)'
        print(f"{r['id']}  {(r.get('duration') or 0) / 1000:5.1f} s  {r['license']:6s} {r['filetype'] or '?':4s} {r['creator'][:20]:20s} {r['title'][:50]}{credit}")
    print(f"{len(rows)} of {d['result_count']} matches. Get with: python get_sfx.py get <id> ... --out audio/{'music' if music else 'sfx'}")


def slugify(title):
    return re.sub(r'[^a-z0-9]+', '-', title.lower()).strip('-')[:40] or 'sound'


def get(args):
    out = Path(opt(args, '--out', 'audio/sfx')); out.mkdir(parents=True, exist_ok=True)
    if not args: sys.exit('get needs one or more ids from search')
    credits = out / 'CREDITS.md'
    text = credits.read_text(encoding='utf-8') if credits.exists() else HEADER
    pieces = catalogue() if any(i.startswith('inc:') for i in args) else []
    for id in args:
        if id.startswith('inc:'):
            p = next((p for p in pieces if p['isrc'] == id[4:]), None)
            if not p: sys.exit(f'{id}: not in the catalogue')
            f, url = out / f"{slugify(p['title'])}-{p['isrc']}.mp3", INC + 'mp3-royaltyfree/' + urllib.parse.quote(p['filename'])
            line = (f"\"{p['title']}\" Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0, "
                    f"https://creativecommons.org/licenses/by/4.0/ Source: {INC} (id {id})")
            note = f"{p['length']}  by 4.0 (credit needed)"
        else:
            r = json.loads(fetch(API + urllib.parse.quote(id) + '/'))
            ext = r.get('filetype') or Path(urllib.parse.urlparse(r['url']).path).suffix.lstrip('.') or 'mp3'
            f, url = out / f"{slugify(r['title'])}-{id[:8]}.{ext}", r['url']
            line = f"{r['attribution']} Source: {r['foreign_landing_url']} (id {id})"
            note = f"{(r.get('duration') or 0) / 1000:.1f} s  {r['license']} {r.get('license_version') or ''}"
            if r['license'] not in ('cc0', 'pdm', 'by'):
                print(f"warning: {r['license']} does not fit a video (SA: the video takes the same licence; ND: no syncing; NC: no commercial use)")
        if not f.exists(): f.write_bytes(fetch(url))
        if id not in text: text += f'- `{f.name}`: {line}\n'
        print(f'{f}  {note}')
    # bytes, not write_text: on Windows that writes CRLF line ends
    credits.write_bytes(text.encode('utf-8')); print(f'credits -> {credits}')


def keep(args):
    out = Path(opt(args, '--out', 'audio/sfx')); matches = opt(args, '--matches', None)
    files = [Path(f) for f in args]
    if matches:
        m = Path(matches)
        # motlab sfx writes paths relative to the folder it ran in; that is usually where scores.json is, else here
        for s in json.loads(m.read_text(encoding='utf-8'))['sounds']:
            if s['result'] == 'match': files.append(next((p for p in (Path(s['file']), m.parent / s['file']) if p.exists()), Path(s['file'])))
    if not files: sys.exit('keep needs sound files, or --matches scores.json with at least one match')
    out.mkdir(parents=True, exist_ok=True); credits = out / 'CREDITS.md'
    text = credits.read_text(encoding='utf-8') if credits.exists() else HEADER
    for f in files:
        if not f.is_file(): sys.exit(f'{f}: not found')
        src = f.parent / 'CREDITS.md'
        line = next((l for l in (src.read_text(encoding='utf-8').splitlines() if src.exists() else []) if l.startswith(f'- `{f.name}`')), None)
        to = out / f.name
        if f.resolve() != to.resolve(): shutil.copyfile(f, to)
        if line and line not in text: text += line + '\n'
        print(f'{to}' + ('' if line else '  (no credit line found: add one if the sound needs it)'))
    credits.write_bytes(text.encode('utf-8')); print(f'credits -> {credits}')


if __name__ == '__main__':
    sys.stdout.reconfigure(errors='replace')   # a title can hold characters a Windows console cannot print
    a = sys.argv[1:]
    if '-h' in a or '--help' in a: print(__doc__); sys.exit(0)
    if not a or a[0] not in ('search', 'get', 'keep'): sys.exit(__doc__)
    {'search': search, 'get': get, 'keep': keep}[a[0]](a[1:])
