# Branding assets and home-screen identity

## Source of the logo
- **Authoritative reference:** the square 640×640 theatre avatar supplied by the project owner (the public Telegram channel avatar), stored unchanged as `frontend/public/brand/source/theatre-avatar-640.jpg`.
- I did **not** find an original SVG or a larger transparent PNG, and I had no network access to the official sites. Everything below is derived mechanically from that one JPEG; no lettering was redrawn or retyped.
- `frontend/public/brand/wordmark-black.png` / `wordmark-white.png`: the two-line «ПОКРОВКА.ТЕАТР» wordmark cut out of the reference (background → transparent via luminance, edges sharpened, upscaled ×4 → 2048×416 px). Black variant for the light theme, white for the dark theme.
- Icons from the original square composition: `favicon.ico`, `favicon-16.png`, `favicon-32.png`, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`; `manifest.webmanifest` lists the 192/512 icons.
- **Limitation:** the source is only 640 px, so the wordmark is resampled, not vector. It is crisp on phones at the loader's size (≤300 CSS px) but a true SVG or ≥2000 px original from the theatre's designer should replace these files when available (same file names, no code change).

## Native home-screen shortcut (Telegram)
Telegram's `addToHomeScreen()` / `checkHomeScreenStatus()` create the shortcut with the **bot's profile picture**, not with the website favicon or manifest. Changing the favicon alone does **not** change it. To make it show the theatre identity:
1. Open **@BotFather** → `/mybots` → choose the bot → **Edit Bot** → **Edit Botpic** → send `frontend/public/brand/source/theatre-avatar-640.jpg`.
2. Users who already added the shortcut keep the old icon; they have to remove it and add it again.
3. The Mini App's own launch splash and icon in the attachment menu are also set in BotFather (`/setmenubutton`, **Edit Bot → Edit Mini App**).
The app does not add an "install" button in this round (no new feature requested).

## Browser fallbacks
`index.html` links `favicon.ico`, the 16/32 px PNGs, the Apple touch icon and the manifest; these matter only for the app opened in a normal browser or saved from Safari/Chrome.

## Loading screen
`BrandLoader`: wordmark centred, 1.8 s opacity pulse (1 → 0.45), fixed intrinsic size (no layout shift), static under `prefers-reduced-motion`, no artificial delay. It stays until the data and the **first story's media** are ready (or 4 s at most), then the home screen is shown; later stories keep loading in the background.
