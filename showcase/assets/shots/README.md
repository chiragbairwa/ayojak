# Real screenshots

Drop real captures here to replace the live interface previews in the slideshow.

Suggested files and the slide each replaces:

| File | Slide | What to capture |
|---|---|---|
| `canvas.png` | Canvas | Advisor connected to api-worker, ui-worker and a remote worker, with the Needs You sidebar open |
| `flow.png` | Flow | The KPI strip plus the step checklist of a running worker |
| `needs-you.png` | Needs You | A guarded `git push` with Allow / Deny, a permission prompt and an advisor question |
| `focus-files.png` | Focus + Files | Focus mode with the Files viewer: a `.md`, an `.html` and a `.pdf` |

Capture at 1440 × 900 or larger (the frame on the page is about 1000 px wide), in the app's Auto theme with the system set to the theme you want. Use a prepared workspace: an advisor, two or three workers, one SSH host, a guarded push and a PDF in the worker folder.

To swap one in, replace that slide's `<div class="aw" …> … </div>` in `index.html` with:

```html
<img class="awshot" src="assets/shots/canvas.png" alt="Ayojak canvas with an advisor and three workers" width="1440" height="900">
```

and add this to `styles.css`:

```css
.awshot { display: block; width: 100%; height: auto; border-radius: 10px; }
```

Until then, the page shows the HTML recreations.
