"""Thin, optional external audio-tool bridge for motlab (earshot, ElevenLabs, local servers).

Runs zero external downloads and requires no third-party Python packages
beyond stdlib. Detects optional installations on PATH / environment variables
and wraps explicit user-authorized calls (`earshot-critique`, `elevenlabs-sfx`,
`elevenlabs-music`, `local-music`, `local-foley`). If an MCP tool (such as
ElevenLabs MCP or earshot MCP) is active in the agent session, prefer calling it
directly and never spend paid credits without explicit user confirmation.

`local-foley` talks to an MMAudio server. MMAudio's released weights are CC-BY-NC 4.0: its output is not for
client or commercial work.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request


def _check_earshot():
    exe = shutil.which('earshot')
    if not exe:
        return {'installed': False, 'models_ready': False}
    try:
        r = subprocess.run([exe, 'doctor'], capture_output=True, text=True, timeout=20)
        models_ready = False
        for line in r.stdout.splitlines():
            if line.startswith('models_cached:'):
                obj = json.loads(line.split(':', 1)[1].strip())
                models_ready = bool(obj) and all(obj.values())
        return {'installed': r.returncode == 0, 'exe': exe, 'models_ready': models_ready}
    except Exception as e:
        return {'installed': False, 'error': str(e)}


def probe_env():
    """Inspect installed optional audio tools and environment endpoints without modifying state."""
    return {
        'earshot': _check_earshot(),
        'elevenlabs': {
            'api_key_set': bool(os.environ.get('ELEVENLABS_API_KEY')),
            'note': 'Prefer active ElevenLabs MCP tools if present; ask user before spending paid credits.',
        },
        'local_sfx_lib': {
            'path': os.environ.get('MOTLAB_SFX_LIB') or os.environ.get('SFX_SKILL_LIBRARY') or None,
            'exists': bool((os.environ.get('MOTLAB_SFX_LIB') or os.environ.get('SFX_SKILL_LIBRARY')) and os.path.isdir(os.environ.get('MOTLAB_SFX_LIB') or os.environ.get('SFX_SKILL_LIBRARY'))),
        },
        'acestep_local': {
            'url': os.environ.get('MOTLAB_ACES_URL') or os.environ.get('ACESTEP_API_URL') or None,
            'cli': shutil.which('acestep') or shutil.which('ace-step') or None,
        },
        'mmaudio_local': {
            'url': os.environ.get('MOTLAB_MMAUDIO_URL') or os.environ.get('MMAUDIO_API_URL') or None,
            'cli': shutil.which('mmaudio') or None,
        },
    }


def _elevenlabs_post(endpoint, payload, out_path, yes=False):
    key = os.environ.get('ELEVENLABS_API_KEY')
    if not key:
        sys.exit('audio_bridge.py: ELEVENLABS_API_KEY is not set (or use an active ElevenLabs MCP tool instead).')
    if not yes:
        sys.exit('audio_bridge.py: pass --confirm-paid to authorize calling the paid ElevenLabs API.')
    data = json.dumps(payload).encode('utf-8')
    req = urllib.request.Request(
        f'https://api.elevenlabs.io{endpoint}',
        data=data,
        method='POST',
        headers={'xi-api-key': key, 'Content-Type': 'application/json', 'Accept': 'audio/mpeg'},
    )
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    try:
        with urllib.request.urlopen(req, timeout=90) as resp, open(out_path, 'wb') as f:
            f.write(resp.read())
    except urllib.error.HTTPError as e:
        body = e.read().decode('utf-8', 'replace')[:300]
        sys.exit(f'ElevenLabs API HTTP {e.code}: {body}')
    print(f'wrote {out_path} (verify next with `motlab sfx` and `audio_check.py`)')


def _post_local_json(url, payload, out_path):
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode('utf-8'),
        method='POST',
        headers={'Content-Type': 'application/json'},
    )
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with urllib.request.urlopen(req, timeout=180) as resp:
        ctype = resp.headers.get('Content-Type', '')
        raw = resp.read()
        if 'application/json' in ctype:
            obj = json.loads(raw.decode('utf-8'))
            raise RuntimeError(f'Endpoint returned JSON instead of audio bytes: {obj}')
        with open(out_path, 'wb') as f:
            f.write(raw)
    print(f'wrote {out_path}')


def main():
    ap = argparse.ArgumentParser(
        prog='audio_bridge.py',
        description='Optional thin bridge to earshot, ElevenLabs API/MCP, local SFX libs, and local AI audio servers.',
    )
    sub = ap.add_subparsers(dest='cmd', required=True)

    p_probe = sub.add_parser('probe', help='Detect optional installed audio tools and env vars')
    p_probe.add_argument('--json', action='store_true')

    p_ec = sub.add_parser('earshot-critique', help='Run earshot critique on a mix or rendered MP4')
    p_ec.add_argument('target')
    p_ec.add_argument('--video')
    p_ec.add_argument('--profile')
    p_ec.add_argument('--fast', action='store_true')
    p_ec.add_argument('--json', action='store_true')

    p_esfx = sub.add_parser('elevenlabs-sfx', help='Generate one SFX via ElevenLabs REST API (costs credits)')
    p_esfx.add_argument('--prompt', required=True)
    p_esfx.add_argument('--out', required=True)
    p_esfx.add_argument('--duration', type=float, default=None)
    p_esfx.add_argument('--influence', type=float, default=0.35)
    p_esfx.add_argument('--confirm-paid', action='store_true', help='Required explicit user-approved flag')

    p_em = sub.add_parser('elevenlabs-music', help='Generate music via ElevenLabs Music API (costs credits)')
    p_em.add_argument('--prompt', required=True)
    p_em.add_argument('--out', required=True)
    p_em.add_argument('--duration-ms', type=int, default=15000)
    p_em.add_argument('--instrumental', action='store_true', default=True)
    p_em.add_argument('--confirm-paid', action='store_true', help='Required explicit user-approved flag')

    p_lm = sub.add_parser('local-music', help='Request audio bytes from a local ACE-Step HTTP endpoint')
    p_lm.add_argument('--prompt', required=True)
    p_lm.add_argument('--out', required=True)
    p_lm.add_argument('--duration', type=float, default=15.0)
    p_lm.add_argument('--bpm', type=float, default=110.0)
    p_lm.add_argument('--url', default=os.environ.get('MOTLAB_ACES_URL') or os.environ.get('ACESTEP_API_URL'))

    p_lf = sub.add_parser('local-foley', help='Request audio from a local MMAudio server (weights CC-BY-NC: non-commercial only)')
    p_lf.add_argument('--prompt', required=True)
    p_lf.add_argument('--out', required=True)
    p_lf.add_argument('--duration', type=float, default=8.0)
    p_lf.add_argument('--url', default=os.environ.get('MOTLAB_MMAUDIO_URL') or os.environ.get('MMAUDIO_API_URL'))

    args = ap.parse_args()
    if args.cmd == 'probe':
        info = probe_env()
        if args.json:
            print(json.dumps(info, indent=2))
        else:
            for k, v in info.items():
                print(f'{k}: {v}')
        return

    if args.cmd == 'earshot-critique':
        if not shutil.which('earshot'):
            sys.exit('earshot is not installed (see https://github.com/Leonxlnx/earshot).')
        cmd = ['earshot', 'critique', args.target]
        if args.video:
            cmd += ['--video', args.video]
        if args.profile:
            cmd += ['--profile', args.profile]
        if args.fast:
            cmd.append('--fast')
        if args.json:
            cmd.append('--json')
        raise SystemExit(subprocess.run(cmd).returncode)

    if args.cmd == 'elevenlabs-sfx':
        # v2, the API's default, is removed on 2027-03-01
        payload = {'text': args.prompt, 'model_id': 'eleven_text_to_sound_v3', 'prompt_influence': args.influence}
        if args.duration is not None:
            payload['duration_seconds'] = args.duration
        _elevenlabs_post('/v1/sound-generation', payload, args.out, yes=args.confirm_paid)
        return

    if args.cmd == 'elevenlabs-music':
        payload = {'prompt': args.prompt, 'music_length_ms': args.duration_ms, 'force_instrumental': args.instrumental}
        _elevenlabs_post('/v1/music', payload, args.out, yes=args.confirm_paid)
        return

    if args.cmd == 'local-music':
        if not args.url:
            sys.exit('audio_bridge.py: set --url or MOTLAB_ACES_URL to a local ACE-Step HTTP audio endpoint.')
        _post_local_json(args.url, {'prompt': args.prompt, 'duration': args.duration, 'bpm': args.bpm}, args.out)
        return

    if args.cmd == 'local-foley':
        if not args.url:
            sys.exit('audio_bridge.py: set --url or MOTLAB_MMAUDIO_URL to a local MMAudio HTTP audio endpoint.')
        print('note: MMAudio weights are CC-BY-NC 4.0, so this sound is not for client or commercial work')
        _post_local_json(args.url, {'prompt': args.prompt, 'duration': args.duration}, args.out)


if __name__ == '__main__':
    main()
