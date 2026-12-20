# Ayojak showcase

The product tour for Ayojak: hero and the four app views, how it works, features, the guard, install steps for every OS, and the FAQ.

Open `index.html` in a browser. There is no build step, no CDN and no external font, so the page works offline.

## What is here

| File | Purpose |
|---|---|
| `index.html` | The page |
| `styles.css` | All styling; light and dark, Auto follows the system |
| `app.js` | Slideshow, theme switch, scroll effects, Allow/Deny demo, copy buttons |
| `assets/` | Logo, favicon, OG image, and `shots/` for real captures |

## The four app views

The views in the slideshow are live HTML and CSS recreations of the app UI, built from `web/index.html` and `web/styles.css` with prepared demo data: an advisor, three workers, an SSH host, a guarded `git push` and a PDF in the Files list. They are not photographs of a running session. The boxes can be dragged by their title bar, and the wires follow them, like the real canvas. At phone widths the preview simplifies itself (the sidebar hides, and the Needs You view keeps the sidebar instead of the canvas).

Real screenshots can replace them: capture the app, put the files in `assets/shots/` (see the README there) and swap the matching `.aw` block for an `<img>`.

## Deploy

Any static host works. On Vercel: import the repository, set the root directory to `showcase/`, use no build command and serve the folder as-is. Set the `og:image` and `twitter:image` meta tags to absolute URLs once the domain is known.

## Notes

- **Theme:** Auto by default. The nav button cycles Auto → Light → Dark and remembers the choice.
- **Motion:** `prefers-reduced-motion` turns off the slideshow autoplay, the marquee, the reveal transitions and the scroll effects.
- **Keyboard:** the view tabs support arrow keys, Home and End; every control is a real button.
- **Copy buttons:** on a browser that blocks clipboard writes, the code is selected and the button asks for Ctrl+C instead.
