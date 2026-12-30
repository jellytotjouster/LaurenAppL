# LaurenAppL site: notes for whoever works on it next

## How it is put together

- `index.html` is the whole site in **one file**, with its pictures written into it. That is how it is authored and previewed, and it stays that way. Do not split it by hand.
- `api/` holds the server functions (scores, blog, sign-ups, the cycle tracker). `media/` holds the large media. `cycle/` is the private tracker.
- Pushing to `main` publishes to laurenappl.com through Vercel. Any other branch gets a preview address.

## What happens when it is published

`vercel.json` runs `node tools/build.mjs`, which writes the copy that goes online into `dist/`:

- every picture of 4 KB or more inside `index.html` becomes its own file in `/a/` (named by its contents, cached for good), so the page a phone has to fetch first is about 0.4 MB on the wire instead of 3.5 MB;
- a short loader is added that fetches those pictures in order: the start screen's first, then Home's, then the rest in the background;
- everything else is copied across unchanged.

If the script fails it publishes `index.html` as it is, and says so in the build log. `node tools/build.mjs --check` proves every picture in `dist/` is byte-for-byte what `index.html` held. `tools/first-pictures.json` only sets the order pictures are fetched in; a picture it does not list is fetched with the rest.

New pictures can go straight into `index.html` as before. Nothing else needs doing.

## What makes phones give up, and the rules that came out of it (December 2026)

iPhone Safari ends a page that asks for too much memory at once, and shows "A problem repeatedly occurred". The opening used to do exactly that. These are the fixes; please keep to them.

1. **SVG filters and masks are sized for what can be seen.** The logo's puddle reflections used a ripple filter and a mask sized for the whole sky (4600 x 3000 units, four times over). A phone holds those at three times the size and redraws them every frame. They are now sized per letter (`qx, qy, qw, qh` in `buildStage`). The picture is identical.
2. **Nothing invisible stays on the page.** A full-screen element at `opacity: 0` costs a phone as much as a visible one. The splash groups, the lightning flash (`.lit`), the bolt board (`:empty`), the Shop's flicker sheet (`html.flk-run`) and the opening's photograph (`#lean-js`) are taken off the page when they are not showing.
3. **The logo's tint is on `.logo`, not on the `svg` inside it**, so the graphics chip does it. Safari tints only what lies inside the drawing's own canvas, so `frame()` gives the drawing a canvas as big as the sky during the opening and a tight one once it has docked. Do not move the filter back onto the `svg`.
4. **Nothing heavy starts during the opening.** The game's music (about 2,800 sound parts) is built once Home has been calm for twelve seconds, or at once when someone heads for Play.

The safety net at the top of `index.html` (`#calm-guard`) still moves a phone that struggles to a lighter version. Its `BUILD` value gives every phone one fresh try of the full site when it changes: change it when a release is meant to fix a problem phones were having. The page marks its big steps in the same trace (`crumb(...)`), so a crash note says where it happened.
