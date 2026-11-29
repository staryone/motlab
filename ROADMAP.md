# Roadmap

How motlab grows from a render engine into a whole video workflow for agents: scenes as code, a viewer for notes on frames, and skills that build the video. [README.md](README.md) covers what motlab does, and [docs/](docs/) covers how.

## Where we are

The latest release is [v0.4.1](https://github.com/staryone/motlab/releases/tag/v0.4.1): the engine, the viewer and two skills (motlab and motlab-assets), on npm as `@motlab/cli`. What changed is in the [release notes](https://github.com/staryone/motlab/releases/tag/v0.4.1) and the [changelog](CHANGELOG.md). Version 0.5.0 is built and on `main`, and the queue below is what it brings and what comes after it.

## What's next

| Version | Item | What it means |
|---------|------|---------------|
| v0.5.0 | Animation on real footage | `track.py` follows points, planes and the camera through a clip, and `comp.js` lays animation onto the footage with warps, matched light, grain and motion blur. |
| v0.5.0 | Mattes and a 3D camera | `motlab matte` finds an object in every frame with SAM 2.1, so animation can pass behind it, and `blender/solve.py` solves a moving camera for three.js. |
| v0.5.0 | Camera, depth and sprites | `camera.js` for keys, shake and parallax, `motlab depth` to cut a photo into layers, and `sprite.js` for sprite sheets and sprite stacks. |
| v0.5.0 | Overlays, alpha and music | Overlays over the whole video, ProRes 4444 with alpha, `beats.py`, and the music's bars on the viewer's timeline. |
| v0.5.0 | History and dark mode | A checkpoint of the project before and after each round of the agent's work, compared and restored in the viewer, and the viewer in dark mode. |
| v0.5.0 | motlab-styles | The third skill: ready-made styles (Ad morph, Kinetic reel, Pixel art), used when you ask for one. |
| Later | Marks on footage | Points, the corners of a screen and outlines drawn on footage in the viewer, saved as data the scene reads. |
| Later | Render on your own machine | Export in the viewer on a VPS hands the render to your laptop when it is on. |
| Later | The viewer on a phone with less setup | `motlab start --tailscale` starts the viewer on your tailnet name, and `motlab start --tunnel` serves it through Cloudflare Tunnel, with no Caddy and no open ports. |
| Later | A dark sign-in page | The sign-in page of a viewer on a domain follows dark mode, as the viewer does. |

## Release history

Every version below links to its notes on [GitHub](https://github.com/staryone/motlab/releases).

| Version | What shipped |
|---------|--------------|
| [v0.1.0](https://github.com/staryone/motlab/releases/tag/v0.1.0) | The first release: the engine, the viewer with notes, versions and export, scene transitions, cut lists for talking heads, the installer for Windows, macOS and Linux, and the asset skill. |
| [v0.2.0](https://github.com/staryone/motlab/releases/tag/v0.2.0) | On npm as `@motlab/cli`, with `motlab setup` putting the skills in place after an npm install. |
| [v0.2.1](https://github.com/staryone/motlab/releases/tag/v0.2.1) | A working `motlab` command under nvm for Windows 2.0, and setup through `npx @motlab/cli setup`. |
| [v0.2.2](https://github.com/staryone/motlab/releases/tag/v0.2.2) | Setup reads PATH right on macOS and Linux, a scene transition survives a lost WebGL context, and `motlab doctor` gives the Linux commands for Chrome. |
| [v0.3.0](https://github.com/staryone/motlab/releases/tag/v0.3.0) | Hermes Agent, a player bar in full screen, notes you can move and resize, a phone layout for the viewer, and renders as root in containers and on servers. |
| [v0.4.0](https://github.com/staryone/motlab/releases/tag/v0.4.0) | The viewer on your own domain behind a password, scenes rendered several at a time, `--only`, scenes that reload when saved, the pencil, layer and `.glsl` transitions, and one recording split into scenes with captions. |
| [v0.4.1](https://github.com/staryone/motlab/releases/tag/v0.4.1) | `motlab --version`, the skills through `npx skills add`, and fixes across the viewer, cut lists and setup. |
