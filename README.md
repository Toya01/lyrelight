<p align="center"><img src="assets/logo.png" width="120" alt="Lyrelight logo"></p>

# Lyrelight

Synced, animated lyrics for Windows. It follows whatever is playing in Spotify or Apple Music and shows the lyrics word by word in a choice of styles (Constellation, Branches, Glow, Karaoke, Kinetic, Minimal).

## Run

```bash
npm install
npm start
```

## Build an installer (Windows)

```bash
npm run dist
```

## Notes

- Lyrics come from [LRCLIB](https://lrclib.net); album art from the iTunes Search API.
- Translations (optional, on by default) use Google Translate's public web endpoint; only the lyric words are sent.
- Some ideas are inspired by [backlit](https://github.com/VedSoni-dev/backlit) (MIT): the word-timing lookup and the album-colour palette code in `src/renderer/palette.js`.

## Licence

MIT
